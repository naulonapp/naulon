<?php
/**
 * The toll itself — the decision path, in the order it must run.
 *
 *   1. human                    → serve normally, always, forever
 *   2. licensed re-read         → serve free (already paid for this)
 *   3. payment presented        → settle, then serve + receipt + license
 *   4. agent, no payment        → 402 with the price
 *
 * What is decided HERE: is this an agent, is this an article, is this the site's own front end
 * calling itself. What is decided by the control plane: the price, the 402 bytes, the
 * settlement, and whether a license is valid. That split is deliberate — see Naulon_Agent and
 * Naulon_Client for why each piece sits where it does.
 *
 * Two properties are non-negotiable and shape everything below:
 *
 * **A human is never touched.** Classification happens before any network call, and a human
 * verdict returns immediately. No reader ever waits on the control plane.
 *
 * **The site never breaks.** Every remote failure has an explicit posture, and the default is
 * to serve. A plugin that 402s a real reader — or white-screens because an API was slow — gets
 * uninstalled and never reinstalled, and then the publisher earns nothing at all. Serving a
 * crawler free is a lost micro-toll; that is the cheap direction and we take it every time.
 *
 * @package naulon
 */

defined( 'ABSPATH' ) || exit;

class Naulon_Enforcer {

	/** The agent's payment, presented on the retry after a 402. */
	const PAYMENT_HEADER = 'PAYMENT-SIGNATURE';

	/** Our price, returned with the 402. */
	const PAYMENT_REQUIRED_HEADER = 'PAYMENT-REQUIRED';

	/** The settlement receipt, returned with the paid content. */
	const PAYMENT_RESPONSE_HEADER = 'PAYMENT-RESPONSE';

	/** The re-read license, returned with the paid content. */
	const LICENSE_HEADER = 'X-Naulon-License';

	/** The holder-of-key proof, forwarded to the control plane when present. */
	const PROOF_HEADER = 'X-Naulon-Proof';

	/** How long a built 402 is reused. In gateway mode a 402 carries no nonce, so it is
	 *  identical for every caller asking about the same resource — a crawler flood is served
	 *  from here at no marginal cost. Short enough that a price change lands quickly. */
	const QUOTE_TTL = 300;

	/** @var Naulon_Enforcer|null */
	private static $instance = null;

	/** @var array|null Memoized decision for this request. */
	private $decision = null;

	/**
	 * The rules' verdict on who is asking, memoized per request (`requester()`).
	 *
	 * @var array|null
	 */
	private $requester = null;

	/** @var array|null How the classifier read this request. Kept so the audit report can say
	 *  WHY a machine was called a machine, without classifying a second time. */
	private $agent_verdict = null;

	/**
	 * The crawler identity check for this request (Naulon_Identity::check), or null when the
	 * user-agent names no crawler. Carried to the report beside the verdict.
	 *
	 * @var array|null
	 */
	private $identity = null;

	/**
	 * The /24 or /48 a forged claim came from, or ''.
	 *
	 * @var string
	 */
	private $forged_from = '';

	/**
	 * Why the last quote answered free, as the gate named it on its 204 (`rule`), or '' when it
	 * named nothing. Set by built_402, read by the decision that serves the free read.
	 *
	 * @var string
	 */
	private $quote_free_reason = '';

	public static function instance() {
		if ( null === self::$instance ) {
			self::$instance = new self();
		}
		return self::$instance;
	}

	public function register() {
		// Early enough to answer before the theme renders anything, late enough that the query
		// is parsed and we know which post was asked for.
		add_action( 'template_redirect', array( $this, 'guard_article' ), 1 );
		// The REST content route hands out the same article through a different door.
		add_filter( 'rest_pre_dispatch', array( $this, 'guard_rest' ), 10, 3 );
		// Full-text feeds are the third door.
		add_action( 'template_redirect', array( $this, 'guard_feed' ), 2 );
	}

	/**
	 * Is enforcement switched on and safe to run at all?
	 *
	 * Verification is a hard prerequisite, not a nicety: without a proven ownership challenge
	 * the control plane refuses to settle for this host, so a 402 we issued could never be
	 * completed. Issuing a price we cannot honor is worse than serving free.
	 *
	 * @return bool
	 */
	public function is_active() {
		$settings = Naulon_Settings::all();
		if ( empty( $settings['enforcement_on'] ) ) {
			return false;
		}
		if ( ! Naulon_Settings::is_connected() || ! Naulon_Settings::is_verified() ) {
			return false;
		}
		// A CNAME to the fleet plus in-app enforcement would toll the same read twice. When the
		// control plane has classified this host as a conflict, we stand down and let the gate
		// do it — surfaced in admin, never silently.
		return 'conflict' !== $this->cached_enforcement_mode();
	}

	/**
	 * The HTML door.
	 *
	 * @return void
	 */
	public function guard_article() {
		if ( is_feed() || ! is_singular() ) {
			return;
		}
		$post = get_queried_object();
		if ( ! $post instanceof WP_Post ) {
			return;
		}
		$this->enforce( $post );
	}

	/**
	 * The feed door — full-text feeds hand out the whole article.
	 *
	 * @return void
	 */
	public function guard_feed() {
		if ( ! is_feed() ) {
			return;
		}
		// A feed is a list, not one article, and summaries are the free discovery plane. Only a
		// full-text feed is a tolled surface; excerpt feeds stay free so agents can still find
		// the work they might pay for.
		if ( ! get_option( 'rss_use_excerpt' ) && is_singular() ) {
			$post = get_queried_object();
			if ( $post instanceof WP_Post ) {
				$this->enforce( $post );
			}
		}
	}

	/**
	 * The REST door. Returning a WP_REST_Response here short-circuits the dispatch.
	 *
	 * @param mixed           $result  Existing short-circuit, if any.
	 * @param WP_REST_Server  $server  The server.
	 * @param WP_REST_Request $request The request.
	 * @return mixed
	 */
	public function guard_rest( $result, $server, $request ) {
		if ( null !== $result ) {
			return $result;
		}
		$route = (string) $request->get_route();
		if ( 1 !== preg_match( '#^/wp/v2/(posts|pages)/(\d+)$#', $route, $m ) ) {
			return $result;
		}
		$post = get_post( (int) $m[2] );
		if ( ! $post instanceof WP_Post ) {
			return $result;
		}

		$decision = $this->decide( $post );
		if ( 'blocked' === $decision['action'] ) {
			// The REST door refuses what the article door refuses; otherwise a blocked crawler reads
			// the same post through /wp-json.
			$response = new WP_REST_Response(
				array(
					'code'    => 'naulon_refused',
					'message' => $decision['reason'],
				),
				403
			);
			$response->header( 'Cache-Control', 'private, no-store' );
			$response->header( 'Vary', 'User-Agent' );
			return $response;
		}
		if ( 'retry' === $decision['action'] ) {
			$response = new WP_REST_Response( array( 'code' => 'naulon_retry' ), 503 );
			$response->header( 'Retry-After', '2' );
			$response->header( 'Cache-Control', 'private, no-store' );
			$response->header( 'Vary', 'User-Agent' );
			return $response;
		}
		if ( 'pay' !== $decision['action'] ) {
			return $result;
		}

		$response = new WP_REST_Response( array( 'code' => 'naulon_payment_required' ), 402 );
		$response->header( self::PAYMENT_REQUIRED_HEADER, $decision['header'] );
		$response->header( 'Cache-Control', 'private, no-store' );
		$response->header( 'Vary', 'User-Agent' );
		return $response;
	}

	/**
	 * Run the decision for a post and act on it. Only reached for a real article request.
	 *
	 * @param WP_Post $post The post.
	 * @return void
	 */
	private function enforce( $post ) {
		// Before the branch, not inside one: the route is user-agent-dependent whatever this
		// particular request turns out to be, and the FREE outcome is the one a shared cache
		// stores and could later replay to a crawler. See vary_user_agent().
		$this->vary_user_agent();

		$decision = $this->decide( $post );

		if ( 'pay' === $decision['action'] ) {
			$this->send_402( $decision );
			return;
		}
		if ( 'blocked' === $decision['action'] ) {
			$this->send_403( $decision );
			return;
		}
		if ( 'retry' === $decision['action'] ) {
			$this->no_store();
			$this->emit_denial( $this->denial_response( $decision, (string) get_permalink() ) );
			return;
		}
		if ( 'settled' === $decision['action'] ) {
			// Paid. Serve the article, with the receipt and the license the agent will present
			// next time instead of paying again.
			$this->no_store();
			foreach ( self::grant_headers( $decision ) as $line ) {
				header( $line );
			}
			return;
		}
		if ( 'reread' === $decision['action'] ) {
			$this->no_store();
			return;
		}
		if ( 'observed' === $decision['action'] ) {
			// Served while observing. Never stored: a cached copy would be replayed to agents after
			// the site starts charging.
			$this->no_store();
			return;
		}
		// 'free' — a human, a non-article, an unpriced resource, or a degraded control plane.
	}

	/**
	 * The dashboard's rules applied to who is asking, once per request: the classifier, crawler
	 * identity and `Naulon_Rules::access`, in the gate's own order. The article page and every
	 * content exit read this same answer, so a side door can never treat a requester differently.
	 *
	 * A request the plugin's own classifier calls a person reads the stored rules without a fetch,
	 * so a reader never waits on the control plane; a machine may refresh them.
	 *
	 * @return array {access: array, identity_ctx: array|null}
	 */
	private function requester() {
		if ( null !== $this->requester ) {
			return $this->requester;
		}
		$signals     = Naulon_Agent::signals_from_request();
		$looks_human = 'human' === Naulon_Agent::classify( $signals, $this->policy() )['kind'];
		// The identity check runs only when the user-agent names a crawler, which is the only
		// case signals_from_request() derives a client address for. Ranges and the armed set are
		// both read from stored copies, never fetched here.
		$identity_ctx = null;
		if ( array_key_exists( 'client_ip', $signals ) ) {
			$identity_ctx = array(
				'compiled'  => Naulon_Ranges::instance()->current(),
				'client_ip' => $signals['client_ip'],
				'now'       => time(),
				'armed'     => Naulon_Rules::instance()->armed(),
			);
		}
		$access              = Naulon_Rules::access( $signals, Naulon_Rules::instance()->get( ! $looks_human ), $this->policy(), $identity_ctx );
		$this->requester = array(
			'access'       => $access,
			'identity_ctx' => $identity_ctx,
		);
		return $this->requester;
	}

	/**
	 * Would the toll charge whoever is asking? True for a machine no rule lets read free, and for a
	 * refused one. False for a person, the site's own front end, the gate's own origin pull, and a
	 * crawler the rules free. Local only: no control-plane call, so a content exit can ask it once
	 * per request and then decide per post from `Naulon_Credits`.
	 *
	 * @return bool
	 */
	public function charges_requester() {
		if ( ! $this->is_active() || $this->is_first_party() || $this->is_fleet_pull() ) {
			return false;
		}
		return 'free' !== $this->requester()['access']['action'];
	}

	/**
	 * The decision. Pure-ish: it reads the request and may call the control plane, but it never
	 * writes a response. Memoized per request so the HTML and feed guards cannot double-settle.
	 *
	 * @param WP_Post $post The post.
	 * @return array {action: free|pay|settled|reread, header, receipt, license, reason}
	 */
	public function decide( $post ) {
		return $this->decide_subject( Naulon_Toll_Subject::for_post( $post ) );
	}

	/**
	 * The decision for an article or a file. Same memo as decide(): one request, one decision.
	 *
	 * @param Naulon_Toll_Subject $subject What was requested.
	 * @return array {action: free|pay|settled|reread|blocked|observed, header, receipt, license, reason}
	 */
	public function decide_subject( Naulon_Toll_Subject $subject ) {
		if ( null !== $this->decision ) {
			return $this->decision;
		}
		$this->decision = $this->compute_decision( $subject );
		return $this->decision;
	}

	/**
	 * Record a decision — in the local diagnostics window AND to the hosted audit plane — and
	 * return it unchanged.
	 *
	 * Only ever called on a path where the requester was already classified as a machine —
	 * humans are not logged at all, anywhere. See Naulon_Log for why that is a position rather
	 * than an omission.
	 *
	 * @param array               $decision The decision.
	 * @param Naulon_Toll_Subject $subject  What was requested.
	 * @return array The decision.
	 */
	private function logged( array $decision, Naulon_Toll_Subject $subject ) {
		$slug = $subject->slug;
		$kind = $this->requested_kind();
		$ua   = $this->header( 'User-Agent' );

		// A forged verdict's reason names the address check, so say it once: as the decision's own
		// reason on the paid path, appended on a fallback that serves free for another reason (no
		// quote, nothing credited), where it would otherwise vanish and a caught impostor would
		// read as an unexplained free Googlebot.
		$forged = null !== $this->agent_verdict && isset( $this->agent_verdict['identity'] ) && 'forged' === $this->agent_verdict['identity'];
		if ( $forged ) {
			$checked = false === strpos( $decision['reason'], $this->agent_verdict['reason'] ) ? 'agent (' . $this->agent_verdict['reason'] . ')' : '';
		} else {
			$checked = Naulon_Identity::describe( $this->identity );
		}
		Naulon_Log::record(
			array(
				'action' => $decision['action'],
				'reason' => '' === $checked ? $decision['reason'] : $decision['reason'] . '; ' . $checked,
				'slug'   => $slug,
				'kind'   => $kind,
				'ua'     => $ua,
			)
		);

		// The same choke point, reported outward. The local window above is what a publisher
		// reads on Diagnostics; this is what makes the decision exist for the Audit and
		// Readiness screens, which otherwise only ever see fleet-proxied traffic and therefore
		// tell an enforcing site that nothing is priced. Cost is bounded to the crawler that
		// caused it — see Naulon_Observer.
		if ( '' !== $subject->resource && empty( $decision['unreported'] ) ) {
			Naulon_Observer::instance()->record(
				array(
					'resource'      => $subject->resource,
					'slug'          => $slug,
					'action'        => $decision['action'],
					'kind'          => $kind,
					'ua'            => $ua,
					'reason'        => null === $this->agent_verdict ? $decision['reason'] : $this->agent_verdict['reason'],
					'price_micro'   => isset( $decision['price_micro'] ) ? (int) $decision['price_micro'] : 0,
					'classified_as' => null === $this->agent_verdict ? 'agent' : $this->agent_verdict['kind'],
					'identity'          => $this->identity,
					'forged_from'       => $this->forged_from,
					'crawler_budget'    => isset( $decision['crawler_budget'] ) ? $decision['crawler_budget'] : null,
					'payment_presented' => ! empty( $decision['payment_presented'] ),
					'free_reason'       => isset( $decision['free_reason'] ) ? $decision['free_reason'] : '',
				)
			);
		}

		return $decision;
	}

	/**
	 * The asking price of a built 402 in integer micro-USDC: the legs when there are any, otherwise
	 * the quote's own price plus its fee legs (an observing site with nobody to pay has no legs).
	 *
	 * @param array $built The built 402: header, legs and quote.
	 * @return int
	 */
	public static function ask_micro( array $built ) {
		if ( ! empty( $built['legs'] ) ) {
			return Naulon_Observer::legs_total( $built['legs'] );
		}
		$quoted = isset( $built['quote']['price'] ) && is_numeric( $built['quote']['price'] ) ? (float) $built['quote']['price'] : 0.0;
		$fees   = 0;
		if ( isset( $built['quote']['extraLegs'] ) && is_array( $built['quote']['extraLegs'] ) ) {
			foreach ( $built['quote']['extraLegs'] as $leg ) {
				if ( is_array( $leg ) && isset( $leg['amount'] ) && ctype_digit( (string) $leg['amount'] ) ) {
					$fees += (int) $leg['amount'];
				}
			}
		}
		// Price plus fee legs: what a buyer would be debited once the site charges.
		return (int) round( $quoted * 1000000 ) + $fees;
	}

	/**
	 * The decision for a priced read that carries no settled payment. Charging answers it with the
	 * 402. Observing serves it instead, with the price it would have asked and whether a payment
	 * was presented: the payment is never settled, so no money moves.
	 *
	 * @param array       $built             The built 402: header and legs.
	 * @param bool        $observing         The site meters rather than charges.
	 * @param bool        $payment_presented A payment header arrived with the request.
	 * @param string|null $crawler_budget    within|over|null, from the crawler's stated price.
	 * @param string      $reason            Why the read is priced, for the log.
	 * @return array
	 */
	public static function unpaid_decision( array $built, $observing, $payment_presented, $crawler_budget, $reason ) {
		// No legs means nobody to pay. Only an observing site is quoted like that. A charging site in
		// that state reads free rather than send an empty 402.
		if ( empty( $built['legs'] ) && ! $observing ) {
			return array(
				'action'  => 'free',
				'header'  => '',
				'receipt' => '',
				'license' => '',
				'reason'  => 'nobody to pay',
			);
		}
		$price = self::ask_micro( $built );
		if ( $observing ) {
			return array(
				'action'            => 'observed',
				'header'            => '',
				'receipt'           => '',
				'license'           => '',
				'reason'            => 'observing; ' . $reason,
				'price_micro'       => $price,
				'crawler_budget'    => $crawler_budget,
				'payment_presented' => (bool) $payment_presented,
			);
		}
		return array(
			'action'         => 'pay',
			'header'         => $built['header'],
			'receipt'        => '',
			'license'        => '',
			'reason'         => $reason,
			'price_micro'    => $price,
			'crawler_budget' => $crawler_budget,
		);
	}

	/**
	 * @param WP_Post $post The post.
	 * @return array
	 */
	private function compute_decision( Naulon_Toll_Subject $subject ) {
		if ( ! $this->is_active() ) {
			return $this->free( 'enforcement inactive' );
		}
		// The site's own front end calls wp-json constantly. Tolling that would 402 the editor
		// the publisher is looking at, which is the fastest possible way to get uninstalled.
		if ( $this->is_first_party() ) {
			return $this->free( 'first-party request' );
		}
		// The gate's own origin pull, after it already charged this read at a crawler route: it is
		// signed by the fleet's agent over this exact host, path and tenant id, so it cannot be
		// replayed onto another page, passed off as another tenant's pull, or double-billed by a
		// runtime sitting behind that route. Decided before classification, and returned as a
		// plain free() rather than logged() — this must not count as a read, must not touch
		// Naulon_Log or Naulon_Observer, and must not make the license-check or quote call that
		// keeps this plugin's in-app heartbeat fresh. See Naulon_Fleet_Pull and
		// packages/enforce/src/decide.ts's "fleet-pull" verdict.
		if ( $this->is_fleet_pull() ) {
			return $this->free( 'origin pull signed by the gate' );
		}
		// Classification runs BEFORE the tollable check, and the order matters for two reasons.
		// A human verdict returns here having touched no database beyond the post already loaded
		// and having written nothing — which is the promise. And everything past this line is
		// known to be a machine, so it can be recorded in the diagnostics window without ever
		// logging a reader.
		// The dashboard's rules, in the gate's own order (Naulon_Rules::access). Null rules, when the
		// control plane could not be read, leave every step exactly as it was before they existed.
		// A request the plugin's own classifier calls a person reads the stored rules without a
		// fetch, so a reader never waits on the control plane; a machine may refresh them.
		$requester           = $this->requester();
		$access              = $requester['access'];
		$identity_ctx        = $requester['identity_ctx'];
		$this->agent_verdict = null !== $access['verdict'] ? $access['verdict'] : array( 'kind' => 'agent', 'reason' => $access['reason'], 'confidence' => 1.0 );
		$this->identity      = $access['identity'];
		$this->forged_from   = '';
		if ( null !== $this->identity && 'forged' === $this->identity['check'] && null !== $identity_ctx && is_string( $identity_ctx['client_ip'] ) ) {
			$parsed            = Naulon_Ip::parse_client_address( $identity_ctx['client_ip'] );
			$this->forged_from = null === $parsed ? '' : Naulon_Ip::truncate( $parsed );
		}
		if ( 'blocked' === $access['action'] ) {
			// The logged reason is the refusal, not the classifier's verdict.
			$this->agent_verdict = array( 'kind' => 'agent', 'reason' => $access['reason'], 'confidence' => 1.0 );
			return $this->logged( $this->blocked( ucfirst( $access['reason'] ) . '.' ), $subject );
		}
		if ( 'free' === $access['action'] ) {
			// A person is never logged. A request whose user-agent names a crawler is not a person
			// by its own account, and without its row the control plane can never arm this site.
			// An agent reading free under the terms is logged too.
			if ( null !== $access['verdict'] && 'human' === $access['verdict']['kind'] && null === $access['identity'] ) {
				return $this->free( $access['reason'] );
			}
			return $this->logged( $this->free( $access['reason'] ), $subject );
		}

		// Only a tollable article is ever gated, and "is anyone NAMED" is the question — not "can
		// this site pay them". A contributor with no wallet here is a DELEGATED payee: the control
		// plane may hold that author's own address and fill the leg, which is the whole point of
		// naming them. Asking `payable_contributors_for` here would decide payability locally and
		// serve free to a crawler the gate had already priced — measured against a live gate, which
		// quoted 0.03 to an author whose wallet exists only on naulon.
		//
		// The gate remains the authority on whether anyone can be paid: a slug nothing can fill
		// answers 204, and `built_402` returning null falls through to a free read below.
		if ( ! $subject->is_tollable() || empty( Naulon_Credits::instance()->contributors_for( $subject->owner ) ) ) {
			return $this->logged(
				$this->free( 'not tollable (nobody credited, unpublished, or opted out)' ),
				$subject
			);
		}

		$slug     = $subject->slug;
		$resource = $subject->resource;
		$post     = $subject->owner;
		$kind     = $this->requested_kind();

		// Already paid for this exact article? Verified by the control plane, which owns the
		// keys and the rules. Its answer is final: not entitled falls through to the 402, so a
		// header that earns a refusal is never a free pass. No answer at all is a gate failure,
		// and a gate failure serves the read.
		$license = $this->header( self::LICENSE_HEADER );
		if ( '' !== $license ) {
			$checked = Naulon_Client::instance()->license_check( $license, $resource, $slug, $kind, $this->header( self::PROOF_HEADER ) );
			$verdict = Naulon_Client::verdict_of( $checked );
			if ( null === $verdict || 'unavailable' === $verdict ) {
				return $this->logged( $this->free( 'licence check unavailable', array( 'free_reason' => 'unavailable' ) ), $subject );
			}
			if ( 'pending' === $verdict ) {
				return $this->logged( self::retry( 'licence check pending' ), $subject );
			}
			if ( 'paid' === $verdict ) {
				return $this->logged(
					array(
						'action'  => 'reread',
						'header'  => '',
						'receipt' => '',
						'license' => '',
						'reason'  => 'valid license',
					),
					$subject
				);
			}
		}

		$built = $this->built_402( $resource, $slug, $kind );
		if ( null === $built ) {
			// No price (free article), or the control plane is unreachable. Either way: serve.
			// A page under the publisher's free path rule is said so, so the Audit can tell a
			// choice from a page nobody priced.
			if ( 'rule' === $this->quote_free_reason ) {
				return $this->logged( $this->free( "free by the site's rule", array( 'free_reason' => 'rule' ) ), $subject );
			}
			return $this->logged( $this->free( 'no quote available' ), $subject );
		}

		$payment = $this->header( self::PAYMENT_HEADER );
		$budget  = Naulon_Observer::crawler_budget(
			$this->header( 'crawler-max-price' ),
			$this->header( 'crawler-exact-price' ),
			self::ask_micro( $built )
		);
		$rules = Naulon_Rules::instance()->get( false );
		// Observing never settles: a presented payment is recorded and the read is served.
		if ( '' === $payment || ( is_array( $rules ) && 'observe' === $rules['tollMode'] ) ) {
			return $this->logged(
				self::unpaid_decision(
					$built,
					is_array( $rules ) && 'observe' === $rules['tollMode'],
					'' !== $payment,
					$budget,
					'agent (' . $this->agent_verdict['reason'] . ')'
				),
				$subject
			);
		}

		// Payment presented — settle it. Everything about moving money happens on the other
		// side of this call; we hand back the legs and quote we were given and are told what
		// happened.
		$settled = Naulon_Client::instance()->settle( $payment, $built['legs'], $built['quote'], $resource );
		$verdict = Naulon_Client::verdict_of( $settled );
		if ( 'paid' === $verdict ) {
			// Write the earnings record before returning. The amounts stored are the ones the
			// control plane put in the 402 the buyer signed — copied, never recomputed.
			Naulon_Ledger::record(
				array(
					'post_id'        => (int) $post->ID,
					'slug'           => $slug,
					'kind'           => $kind,
					'settlement_ref' => isset( $settled['body']['settlementRef'] ) ? (string) $settled['body']['settlementRef'] : '',
					'payer'          => isset( $settled['body']['payer'] ) ? (string) $settled['body']['payer'] : '',
					'legs'           => $built['legs'],
					'mode'           => Naulon_Ledger::mode_from_header( $built['header'] ),
				)
			);

			return $this->logged(
				array(
					'action'  => 'settled',
					'header'  => '',
					'receipt' => isset( $settled['body']['responseHeader'] ) ? (string) $settled['body']['responseHeader'] : '',
					'license' => isset( $settled['body']['licenseJws'] ) ? (string) $settled['body']['licenseJws'] : '',
					'reason'  => 'settled',
				),
				$subject
			);
		}

		// A charge for this read is already running: retry, never a second offer.
		if ( 'pending' === $verdict ) {
			return $this->logged( self::retry( 'settlement pending' ), $subject );
		}

		// No verdict from the settling side: the read is served, whether or not the payment moved,
		// because billing again could charge twice. `unavailable` is the gate saying so itself, and
		// it already recorded the read; reporting it again would count one outage twice.
		if ( null === $verdict || 'unavailable' === $verdict ) {
			return $this->logged(
				$this->free( 'settlement unavailable', 'unavailable' === $verdict ? array( 'unreported' => true ) : array( 'free_reason' => 'unavailable' ) ),
				$subject
			);
		}

		// Settlement refused. Re-present the price rather than serving: the agent asked to pay
		// and the control plane said no, so the honest answer is the bill again, not free content.
		return $this->logged(
			array(
				'action'      => 'pay',
				'header'      => $built['header'],
				'receipt'     => '',
				'license'     => '',
				'reason'      => 'settlement failed',
				'price_micro' => Naulon_Observer::legs_total( $built['legs'] ),
			),
			$subject
		);
	}

	/**
	 * The built 402 for a resource, cached. Returns null when the resource is free or the
	 * control plane could not be reached.
	 *
	 * @param string $resource Absolute URL.
	 * @param string $slug     Canonical slug.
	 * @param string $kind     read|citation.
	 * @return array|null {header, legs, quote}
	 */
	private function built_402( $resource, $slug, $kind ) {
		$cache_key               = 'naulon_402_' . md5( $slug . '|' . $kind );
		$cached                  = get_transient( $cache_key );
		$this->quote_free_reason = '';
		if ( is_array( $cached ) ) {
			if ( isset( $cached['free_reason'] ) && is_string( $cached['free_reason'] ) ) {
				$this->quote_free_reason = $cached['free_reason'];
			}
			return isset( $cached['header'] ) ? $cached : null;
		}

		$response = Naulon_Client::instance()->quote( $resource, $slug, $kind, true );

		// 204 = the deliberate don't-gate signal. Cache it too, so a free article does not ask
		// again on every crawl.
		if ( $response['ok'] && 204 === $response['status'] ) {
			$why                     = isset( $response['free_reason'] ) && in_array( $response['free_reason'], Naulon_Observer::FREE_REASONS, true ) ? $response['free_reason'] : '';
			$this->quote_free_reason = $why;
			set_transient( $cache_key, array( 'free' => true, 'free_reason' => $why ), self::QUOTE_TTL );
			return null;
		}
		if ( ! $response['ok'] || ! isset( $response['body']['x402']['header'] ) ) {
			// Unreachable, unauthorized, or an unexpected shape. Do NOT cache a failure — the
			// next request should try again — and serve free meanwhile.
			return null;
		}

		$quote = $response['body'];
		$x402  = $quote['x402'];
		unset( $quote['x402'] ); // /verify wants the quote as the gate priced it, nothing added.

		$built = array(
			'header' => (string) $x402['header'],
			'legs'   => isset( $x402['legs'] ) && is_array( $x402['legs'] ) ? $x402['legs'] : array(),
			'quote'  => $quote,
		);

		// Cache ONLY a nonce-free 402.
		//
		// In gateway mode the 402 carries no nonce — the deposit-backed settle is the replay
		// guard — so the same bytes are correct for every caller and a crawler flood costs one
		// call. In mock mode each leg carries its OWN replay nonce, which is consumed on
		// settle: handing a cached nonce to a second agent would make its payment fail against
		// an already-spent nonce. So we look at what we actually received rather than assuming
		// a mode, and skip the cache when a nonce is present.
		// Nor a quote with nobody to pay (an observing site with no wallet): once the owner adds one and
		// starts charging, a cached empty quote would keep serving those pages free until it expired.
		if ( ! empty( $built['legs'] ) && ! self::carries_nonce( $built['legs'] ) ) {
			set_transient( $cache_key, $built, self::QUOTE_TTL );
		}
		return $built;
	}

	/**
	 * Does any leg carry a replay nonce?
	 *
	 * @param array $legs Settlement legs from the built 402.
	 * @return bool
	 */
	private static function carries_nonce( array $legs ) {
		foreach ( $legs as $leg ) {
			if ( isset( $leg['requirements']['extra']['nonce'] ) && '' !== $leg['requirements']['extra']['nonce'] ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Send the 402.
	 *
	 * @param array $decision The decision.
	 * @return void
	 */
	private function send_402( array $decision ) {
		$this->no_store();
		$this->emit_denial( $this->denial_response( $decision, (string) get_permalink() ) );
	}

	/**
	 * The response that refuses a read: the 402 with its price, or the 403 a rule decided. Null
	 * for any decision that serves the content. Built rather than sent, so the article page and the
	 * file route answer an agent with the same bytes.
	 *
	 * @param array  $decision The decision.
	 * @param string $resource The URL the agent asked for.
	 * @return array|null {status: int, headers: string[], body: string}
	 */
	public function denial_response( array $decision, $resource ) {
		$headers = self::no_store_headers();
		// The licence, on the response that most needs it. An agent meeting a 402 holds this
		// response already; without the pointer it must fetch robots.txt before it can learn what
		// the terms are, and the terms are what decide whether paying is even permitted. Empty
		// when no document is stored: we never advertise what we do not serve.
		$license_link = Naulon_License::instance()->link_header();
		if ( '' !== $license_link ) {
			$headers[] = 'Link: ' . $license_link;
		}
		if ( 'pay' === $decision['action'] ) {
			$headers[] = self::PAYMENT_REQUIRED_HEADER . ': ' . $decision['header'];
			$headers[] = 'Content-Type: application/json; charset=utf-8';
			return array(
				'status'  => 402,
				'headers' => $headers,
				'body'    => (string) wp_json_encode(
					array(
						'error'    => 'payment required',
						'resource' => esc_url_raw( $resource ),
					)
				),
			);
		}
		if ( 'retry' === $decision['action'] ) {
			$headers[] = 'Retry-After: 2';
			$headers[] = 'Content-Type: application/json; charset=utf-8';
			return array(
				'status'  => 503,
				'headers' => $headers,
				'body'    => (string) wp_json_encode( array( 'error' => 'pending' ) ),
			);
		}
		if ( 'blocked' === $decision['action'] ) {
			$headers[] = 'Content-Type: text/plain; charset=utf-8';
			return array(
				'status'  => 403,
				'headers' => $headers,
				'body'    => esc_html( $decision['reason'] ),
			);
		}
		return null;
	}

	/**
	 * The headers a served read carries after payment: the receipt and the licence the agent
	 * presents next time instead of paying again.
	 *
	 * @param array $decision The decision.
	 * @return string[]
	 */
	public static function grant_headers( array $decision ) {
		$headers = array();
		if ( 'settled' === $decision['action'] && '' !== $decision['receipt'] ) {
			$headers[] = self::PAYMENT_RESPONSE_HEADER . ': ' . $decision['receipt'];
		}
		if ( 'settled' === $decision['action'] && '' !== $decision['license'] ) {
			$headers[] = self::LICENSE_HEADER . ': ' . $decision['license'];
		}
		return $headers;
	}

	/**
	 * Send a denial built by denial_response() and stop.
	 *
	 * @param array $response {status, headers, body}.
	 * @return void
	 */
	private function emit_denial( array $response ) {
		status_header( $response['status'] );
		foreach ( $response['headers'] as $line ) {
			header( $line, 0 !== stripos( $line, 'link:' ) );
		}
		echo $response['body']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- built by denial_response(): wp_json_encode() of esc_url_raw(), or esc_html().
		exit;
	}

	/**
	 * Is this the site talking to itself? A logged-in cookie, a REST nonce, or a same-origin
	 * referer. Getting this wrong 402s the publisher's own editor, so it is checked before
	 * anything else and is deliberately generous.
	 *
	 * @return bool
	 */
	public function is_first_party() {
		// A signed-in user. On a REST request WordPress itself makes this true only when the cookie
		// arrives with a valid `wp_rest` nonce, so the site's editor is covered here.
		//
		// Nothing a client merely sends counts: not an X-WP-Nonce (WordPress gives every
		// logged-out visitor the same one, and many themes print it into public pages), not an
		// Origin or Referer naming this site. Each was a one-header way to read every article
		// free. The site's own front end runs in a person's browser, which reads free anyway.
		if ( is_user_logged_in() ) {
			return true;
		}
		/**
		 * Filter the first-party verdict — the escape hatch for a headless front end on another
		 * origin, which would otherwise be tolled like any other machine.
		 *
		 * @param bool $first_party Current verdict.
		 */
		return (bool) apply_filters( 'naulon_is_first_party', false );
	}

	/**
	 * Is this request the gate's own signed origin pull? Cheap when the rule is off: a site with
	 * no configured fleet agent or tenant id never even reads the request's signature headers.
	 * Both must be configured — the agent host alone only proves SOME naulon tenant signed the
	 * request, never that it was signed for this site, since the gate signs a pull for every
	 * tenant it hosts.
	 *
	 * @return bool
	 */
	private function is_fleet_pull() {
		$fleet_agent = Naulon_Rules::instance()->fleet_agent();
		if ( '' === $fleet_agent ) {
			return false;
		}
		$fleet_publisher = Naulon_Rules::instance()->fleet_publisher();
		if ( '' === $fleet_publisher ) {
			return false;
		}
		$headers = array(
			'signature-input'    => $this->header( 'Signature-Input' ),
			'signature'          => $this->header( 'Signature' ),
			'signature-agent'    => $this->header( 'Signature-Agent' ),
			'x-naulon-publisher' => $this->header( 'X-Naulon-Publisher' ),
		);
		return Naulon_Fleet_Pull::verify( $headers, $this->header( 'Host' ), $this->request_path(), $fleet_agent, $fleet_publisher );
	}

	/**
	 * The request path WordPress was actually asked for, no query string. What the signer covers
	 * with `@path` is the path alone — a query string riding along would make an otherwise valid
	 * signature fail to verify, which is the correct outcome for a URL variant nobody signed.
	 *
	 * @return string
	 */
	private function request_path() {
		// Raw on purpose: the signature covers these exact bytes, and sanitize_text_field() strips
		// percent-encoded octets, which would fail every signed pull for a path that carries one.
		$uri = isset( $_SERVER['REQUEST_URI'] ) ? (string) wp_unslash( $_SERVER['REQUEST_URI'] ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- compared byte for byte against a signature, never output or stored.
		$path = wp_parse_url( $uri, PHP_URL_PATH );
		return is_string( $path ) ? $path : '';
	}

	/**
	 * The publisher's classification policy. Cached from the control plane where available.
	 *
	 * @return array
	 */
	private function policy() {
		$settings = Naulon_Settings::all();
		// The plugin's own lists. The dashboard's crawler exceptions are joined to these inside
		// Naulon_Rules::access.
		return array(
			'seo_allowlist' => isset( $settings['seo_allowlist'] ) && is_array( $settings['seo_allowlist'] ) ? $settings['seo_allowlist'] : array(),
			'charge_list'   => isset( $settings['charge_list'] ) && is_array( $settings['charge_list'] ) ? $settings['charge_list'] : array(),
		);
	}

	/**
	 * The last classification of this host by the control plane, cached. Used only to stand
	 * down on a `conflict`.
	 *
	 * @return string
	 */
	private function cached_enforcement_mode() {
		$cached = get_transient( 'naulon_enforcement_mode' );
		return is_string( $cached ) ? $cached : '';
	}

	/**
	 * A read, or a citation? An agent declares which by header; anything else is a read.
	 *
	 * @return string
	 */
	private function requested_kind() {
		return 'citation' === strtolower( $this->header( 'X-Naulon-Kind' ) ) ? 'citation' : 'read';
	}

	/**
	 * One request header, or ''.
	 *
	 * @param string $name Header name.
	 * @return string
	 */
	private function header( $name ) {
		$key = 'HTTP_' . strtoupper( str_replace( '-', '_', $name ) );
		if ( ! isset( $_SERVER[ $key ] ) ) {
			return '';
		}
		return trim( sanitize_text_field( wp_unslash( $_SERVER[ $key ] ) ) );
	}

	/**
	 * The headers no_store() sends beside nocache_headers(). LiteSpeed Cache honours its own
	 * header, not DONOTCACHEPAGE alone, so without it a stored 402 or 403 is replayed to the next
	 * person who asks for the page.
	 *
	 * @return string[]
	 */
	public static function no_store_headers() {
		return array(
			'Cache-Control: private, no-store',
			'X-LiteSpeed-Cache-Control: no-cache',
		);
	}

	/**
	 * Keep every cache layer off an agent response. A cached 402 served to a human, or cached
	 * paid content served to someone who did not pay, are both worse than no caching at all.
	 *
	 * @return void
	 */
	public function no_store() {
		if ( ! defined( 'DONOTCACHEPAGE' ) ) {
			// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedConstantFound -- a third-party cache constant, recognized by name.
			define( 'DONOTCACHEPAGE', true );
		}
		nocache_headers();
		foreach ( self::no_store_headers() as $line ) {
			header( $line );
		}
	}

	/**
	 * Partition every shared cache by user agent on a tolled route.
	 *
	 * The same article URL answers a human 200, an agent 402, or paid content, decided from the
	 * user agent. A shared cache keying on URL alone is therefore free to serve one caller's
	 * response to another, and the dangerous direction is silent: a human's cached 200 handed to
	 * a crawler is a free read with no 402, no quote call, no earnings and no trace anywhere in
	 * WordPress — the site simply under-earns forever. `no_store()` cannot prevent it, because
	 * the artifact being replayed is a legitimate human response the publisher is entitled to
	 * cache.
	 *
	 * `Vary: User-Agent` is the header that closes it, and it must ride the FREE response too —
	 * that is the entry the cache actually stores. The naulon gate stamps exactly this on every
	 * gateable-route response for the same reason (`stampGateCacheHeaders` in @naulon/tollgate);
	 * the plugin makes the same decision in PHP and owed the same header.
	 *
	 * Merged, never clobbered: a publisher's own `Vary` (a theme varying on `Accept-Encoding`,
	 * say) has to survive.
	 *
	 * @return void
	 */
	public function vary_user_agent() {
		if ( headers_sent() ) {
			return;
		}
		$existing = '';
		foreach ( headers_list() as $sent ) {
			if ( 0 === stripos( $sent, 'vary:' ) ) {
				$existing = trim( substr( $sent, 5 ) );
			}
		}
		$merged = self::merge_vary( $existing );
		if ( '' !== $merged ) {
			header( 'Vary: ' . $merged );
		}
	}

	/**
	 * The merge itself, pure so its branches are testable without a live request.
	 *
	 * Returns '' when the existing header already covers the user agent — `*` or an explicit
	 * `User-Agent` in any casing — so the caller sends nothing and leaves the origin's value alone.
	 *
	 * @param string $existing Current Vary header value, '' when unset.
	 * @return string The value to send, or '' to send nothing.
	 */
	public static function merge_vary( $existing ) {
		$existing = trim( (string) $existing );
		if ( '' === $existing ) {
			return 'User-Agent';
		}
		foreach ( explode( ',', $existing ) as $field ) {
			$field = strtolower( trim( $field ) );
			if ( '*' === $field || 'user-agent' === $field ) {
				return '';
			}
		}
		return $existing . ', User-Agent';
	}

	/**
	 * @param string $reason Why this read is free.
	 * @return array
	 */
	private function blocked( $reason ) {
		return array(
			'action'  => 'blocked',
			'header'  => '',
			'receipt' => '',
			'license' => '',
			'reason'  => $reason,
		);
	}

	/**
	 * Send the 403 for a blocked crawler or a use the terms refuse. Never cached: the same URL
	 * is a free read for a person.
	 *
	 * @param array $decision The decision.
	 * @return void
	 */
	private function send_403( array $decision ) {
		$this->no_store();
		$this->emit_denial( $this->denial_response( $decision, (string) get_permalink() ) );
	}

	/**
	 * A charge for this read is already running, or its outcome is not known yet: answer 503 with
	 * Retry-After and no offer, because a 402 here would invite a second payment for one read.
	 *
	 * @param string $reason Logged reason.
	 * @return array
	 */
	private static function retry( $reason ) {
		return array(
			'action'  => 'retry',
			'header'  => '',
			'receipt' => '',
			'license' => '',
			'reason'  => $reason,
		);
	}

	private function free( $reason, array $extra = array() ) {
		return array_merge(
			array(
				'action'  => 'free',
				'header'  => '',
				'receipt' => '',
				'license' => '',
				'reason'  => $reason,
			),
			$extra
		);
	}

	/**
	 * Test seam: forget the memoized decision.
	 *
	 * @return void
	 */
	public function reset() {
		$this->decision          = null;
		$this->requester         = null;
		$this->agent_verdict     = null;
		$this->identity          = null;
		$this->forged_from       = '';
		$this->quote_free_reason = '';
	}
}
