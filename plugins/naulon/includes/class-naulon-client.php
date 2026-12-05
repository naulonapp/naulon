<?php
/**
 * The control-plane HTTP client. Every call in here is server-side; the key never reaches a
 * browser.
 *
 * Timeouts are short and every failure is a value, never an exception: a plugin that breaks a
 * WordPress site gets uninstalled and never reinstalled, so an unreachable control plane must
 * degrade to "serve the page" rather than to a white screen. The request-path timeout is
 * deliberately tighter than the admin one — a reader is waiting on the first, an administrator
 * who just clicked a button is waiting on the second and would rather wait than retry.
 *
 * @package naulon
 */

defined( 'ABSPATH' ) || exit;

class Naulon_Client {

	/** Request-path budget: a reader is blocked on this. */
	const TIMEOUT_REQUEST = 2;

	/** Admin-action budget: verification and settlement calls may legitimately take longer. */
	const TIMEOUT_ADMIN = 10;

	/** @var Naulon_Client|null */
	private static $instance = null;

	public static function instance() {
		if ( null === self::$instance ) {
			self::$instance = new self();
		}
		return self::$instance;
	}

	/**
	 * Enforcement status for every host this key's tenant owns. Doubles as the connectivity
	 * probe and as the key-rotation validator — a new key is checked HERE before it replaces
	 * the stored one, so a typo cannot take the toll offline.
	 *
	 * Note the path: `enforce-status`, not `status`. There is no `/_naulon/status` route.
	 *
	 * @param string|null $key Override key (rotation check). Null = the stored key.
	 * @return array {ok:bool, status:int, body:array|null, error:string}
	 */
	public function enforce_status( $key = null, $base = null ) {
		// The site's own address rides along so a gate that issues per-site keys can tell whose
		// key this is. A hosted control plane ignores it.
		return $this->request( 'GET', '/_naulon/enforce-status?' . http_build_query( array( 'resource' => home_url( '/' ) ) ), null, self::TIMEOUT_ADMIN, $key, $base );
	}

	/**
	 * Open (or re-fetch) the ownership challenge for a host, and learn what to serve.
	 * `well-known` is the default because a plugin can always serve a file path, whereas the
	 * meta tag depends on the theme actually rendering wp_head.
	 *
	 * @param string $host   The host to prove.
	 * @param string $method well-known|meta-tag|dns-txt.
	 * @return array
	 */
	public function open_challenge( $host, $method = 'well-known' ) {
		return $this->request(
			'POST',
			'/_naulon/verify-host',
			array(
				'host'   => $host,
				'method' => $method,
			),
			self::TIMEOUT_ADMIN
		);
	}

	/**
	 * Ask the control plane to fetch the challenge and stamp ownership. 200 = proven; 409 is a
	 * normal "not yet" carrying the reason a diagnosis is built from, NOT an error.
	 *
	 * @param string $host The host being proven.
	 * @return array
	 */
	public function check_challenge( $host ) {
		return $this->request( 'POST', '/_naulon/verify-host/check', array( 'host' => $host ), self::TIMEOUT_ADMIN );
	}

	/**
	 * This tenant's challenge state.
	 *
	 * @return array
	 */
	public function list_challenges() {
		return $this->request( 'GET', '/_naulon/verify-host', null, self::TIMEOUT_ADMIN );
	}

	/**
	 * Price one resource. `204` is the deliberate don't-gate signal (untollable, wallet-less,
	 * free-listed) and comes back as ok:true with a null body — free is an ANSWER, not a
	 * failure.
	 *
	 * This call is also the in-app liveness heartbeat: `/quote` and `/verify` are the only two
	 * legs that stamp `last_inapp_verify_at` upstream, so a site that prices locally and has
	 * not been paid yet would otherwise read as a dead integration and get flagged
	 * `reconnect_sdk`. Calling it on cron keeps the record honest and refreshes the price.
	 *
	 * @param string $resource Absolute URL of the resource.
	 * @param string $slug     Canonical slug.
	 * @param string $kind     read|citation.
	 * @return array
	 */
	/**
	 * The publisher's enforcement config for this site, including `rules`: the dashboard's
	 * crawler blocks and stated terms, pre-resolved so this plugin applies them without
	 * re-deriving any rule. See Naulon_Rules.
	 *
	 * Carries `X-Naulon-Capabilities: fleet-pull` unconditionally — a capability of this BUILD,
	 * not of the site's configuration. It tells the control plane that whatever code answers this
	 * fetch already stands down on the gate's own signed origin pull (Naulon_Fleet_Pull), so it
	 * can stop treating a crawler route plus in-app enforcement as a double-toll conflict once a
	 * live fetch carrying it lands.
	 *
	 * @param string $resource Any absolute URL on this site; the control plane resolves the host.
	 * @return array
	 */
	public function enforce_config( $resource ) {
		$headers = array( 'x-naulon-capabilities' => 'fleet-pull' );
		// Whether this host can toll files, as the self-test last measured it. Absent until the
		// test has run once, which the control plane reads as "not reported", never as working.
		$file_toll = Naulon_File_Probe::header_for( Naulon_File_Probe::instance()->last() );
		if ( '' !== $file_toll ) {
			$headers['x-naulon-file-toll'] = $file_toll;
		}
		return $this->request(
			'GET',
			'/_naulon/enforce-config?' . http_build_query( array( 'resource' => $resource ) ),
			null,
			self::TIMEOUT_REQUEST,
			null,
			null,
			$headers
		);
	}

	public function quote( $resource, $slug, $kind = 'read', $build_402 = false ) {
		$args = array(
			'resource' => $resource,
			'slug'     => $slug,
			'kind'     => $kind,
		);
		// `build=402` asks the control plane to ALSO return the built 402 — the header bytes and
		// the settlement legs — derived by the same builder the gate uses and the same one
		// /verify re-derives legs with when it checks our settle request.
		//
		// This is why there is no money math in this plugin. Converting a quote into legs means
		// atomic USDC conversion, the co-author split and its remainder rule, and the exact
		// requirements shape. Re-implementing that in PHP would be a second source of truth for
		// how much each author is paid, and a rounding difference would not throw — it would
		// quietly pay the wrong amount. So we do not implement it; we ask for the answer.
		// This plugin can observe, so it may be quoted a read with nobody to pay: priced for the
		// report, never sent as a 402 (Naulon_Enforcer::unpaid_decision).
		$args['observe'] = '1';
		if ( $build_402 ) {
			$args['build'] = '402';
		}
		return $this->request( 'GET', '/_naulon/quote?' . http_build_query( $args ), null, self::TIMEOUT_REQUEST );
	}

	/**
	 * The verdicts `/verify` and `/license/check` answer with. Mirrors `GATE_VERDICTS` in
	 * `@naulon/shared`; `GateVerdictTest` holds it to `test-fixtures/vocabulary.json`.
	 */
	const VERDICTS = array( 'paid', 'refused', 'pending', 'unavailable' );

	/**
	 * What to do with an answer from `/verify` or `/license/check`, as `gateAnswer` in
	 * `@naulon/shared` reads it: the body's `verdict` when it has one; otherwise `refused` for a 4xx,
	 * and null (no verdict: serve the page) for anything else.
	 *
	 * A 4xx without a verdict is refused because the agent can provoke one: its payment header can
	 * trip a body limit, a firewall or a rate limiter in front of the gate, and serving on that would
	 * make the header a free pass. Only a failure no request can choose serves the page.
	 *
	 * @param array $response A response from request(): {ok, status, body, error}.
	 * @return string|null
	 */
	public static function verdict_of( array $response ) {
		$body = isset( $response['body'] ) ? $response['body'] : null;
		if ( is_array( $body ) && isset( $body['verdict'] ) && is_string( $body['verdict'] ) && in_array( $body['verdict'], self::VERDICTS, true ) ) {
			return $body['verdict'];
		}
		$status = isset( $response['status'] ) ? (int) $response['status'] : 0;
		return ( $status >= 400 && $status < 500 ) ? 'refused' : null;
	}

	/**
	 * Settle a presented payment. The control plane verifies the buyer's signature, moves the
	 * money buyer→author (custody-free — nothing is ever held here or there), and mints the
	 * re-read license.
	 *
	 * `legs` and `quote` are handed back exactly as received from `quote(build_402: true)`.
	 * The control plane re-derives what the legs SHOULD be and refuses a mismatch, so a stale
	 * or tampered cache fails to a 400 rather than to a mispayment.
	 *
	 * @param string $payment  The buyer's payment-signature header value.
	 * @param array  $legs     Legs from the built 402.
	 * @param array  $quote    The quote from the same response.
	 * @param string $resource Absolute URL of the resource being paid for.
	 * @return array
	 */
	public function settle( $payment, array $legs, array $quote, $resource ) {
		return $this->request(
			'POST',
			'/_naulon/verify',
			array(
				'payment'  => $payment,
				'legs'     => $legs,
				'quote'    => $quote,
				'resource' => $resource,
			),
			self::TIMEOUT_ADMIN
		);
	}

	/**
	 * Does a presented license entitle a free re-read?
	 *
	 * Verified by the control plane rather than here, for the same reason the 402 is built
	 * there: local verification would mean re-implementing EdDSA JWS verification plus the
	 * entitlement rules (issuer and audience pinning, slug scope, read vs citation, expiry,
	 * holder-of-key binding). A second implementation of security-critical verification is a
	 * second chance to accept a forged token.
	 *
	 * @param string $license  The presented license JWS.
	 * @param string $resource Absolute URL being re-read.
	 * @param string $slug     Canonical slug.
	 * @param string $kind     read|citation.
	 * @param string $proof    Forwarded holder-of-key proof header, or ''.
	 * @return array
	 */
	public function license_check( $license, $resource, $slug, $kind = 'read', $proof = '' ) {
		$body = array(
			'license'  => $license,
			'resource' => $resource,
			'slug'     => $slug,
			'kind'     => $kind,
		);
		if ( '' !== $proof ) {
			$body['proof'] = $proof;
		}
		return $this->request( 'POST', '/_naulon/license/check', $body, self::TIMEOUT_REQUEST );
	}

	/**
	 * Report gating decisions to the audit plane.
	 *
	 * Always a JSON ARRAY, even for one report: the endpoint accepts either shape, and sending
	 * the array form unconditionally means a batch and a single decision travel the same code
	 * path here and on the far side.
	 *
	 * The two money verdicts are refused by the endpoint with a 400 that explains why, and
	 * Naulon_Observer never builds one — see that class for the writer split.
	 *
	 * @param array $reports One or more observation reports.
	 * @return array {ok:bool, status:int, body:array|null, error:string}
	 */
	public function observe( array $reports ) {
		return $this->request( 'POST', '/_naulon/observe', array_values( $reports ), self::TIMEOUT_REQUEST );
	}

	/**
	 * The gate's merged crawler-ranges document. Public, so it carries no credential.
	 *
	 * Refused over plain http: these ranges decide which requests may be charged as impostors,
	 * so a document an on-path attacker could rewrite must never be applied. A local test gate
	 * opts in through the `naulon_crawler_ranges_allow_http` filter, which no real install sets.
	 *
	 * @return array {ok:bool, status:int, body:array|null, error:string}
	 */
	public function crawler_ranges() {
		$base = Naulon_Settings::api_base();
		if ( 0 !== strpos( $base, 'https://' ) && ! apply_filters( 'naulon_crawler_ranges_allow_http', false ) ) {
			return array(
				'ok'     => false,
				'status' => 0,
				'body'   => null,
				'error'  => 'non-https base',
			);
		}
		$response = wp_remote_get(
			$base . '/.well-known/naulon/crawler-ranges.json',
			array(
				'timeout'             => self::TIMEOUT_ADMIN,
				'redirection'         => 0,
				// Stop reading past the size a real document could have. A cut-off body does not
				// decode, so an oversized one is refused without ever being held whole.
				'limit_response_size' => Naulon_Ranges::MAX_BYTES + 1,
				'headers'             => array( 'Accept' => 'application/json' ),
			)
		);
		if ( is_wp_error( $response ) ) {
			return array(
				'ok'     => false,
				'status' => 0,
				'body'   => null,
				'error'  => $response->get_error_message(),
			);
		}
		$status = (int) wp_remote_retrieve_response_code( $response );
		$body   = json_decode( (string) wp_remote_retrieve_body( $response ), true );
		return array(
			'ok'     => 200 === $status && is_array( $body ),
			'status' => $status,
			'body'   => is_array( $body ) ? $body : null,
			'error'  => '',
		);
	}

	/**
	 * This site's RSL licence, as the gate generates it.
	 *
	 * Read from the `license` field of the enforcement config, the document every gate serves to
	 * an in-app runtime, so a hosted control plane and a self-hosted gate answer it the same way
	 * and there is one licence route to depend on, not two.
	 *
	 * Admin-length timeout even though a crawler can trigger it. The alternative is publishing
	 * no licence at all on a slow tick, and the result is cached for hours.
	 *
	 * @return array {ok:bool, status:int, xml:string, error:string}
	 */
	public function license_xml() {
		if ( ! Naulon_Settings::is_connected() ) {
			return array(
				'ok'     => false,
				'status' => 0,
				'xml'    => '',
				'error'  => 'not connected',
			);
		}
		$response = $this->request(
			'GET',
			'/_naulon/enforce-config?' . http_build_query( array( 'resource' => home_url( '/' ) ) ),
			null,
			self::TIMEOUT_ADMIN
		);
		$body = is_array( $response['body'] ) && isset( $response['body']['license'] ) && is_string( $response['body']['license'] )
			? $response['body']['license']
			: '';
		// Something that is not an RSL document is a failure, not a licence: serving a login or
		// captcha page from something in front of the gate as our terms is worse than nothing.
		$looks_rsl = ( false !== strpos( $body, '<rsl' ) );
		return array(
			'ok'     => $response['ok'] && $looks_rsl,
			'status' => $response['status'],
			'xml'    => $looks_rsl ? $body : '',
			'error'  => $response['ok'] ? ( $looks_rsl ? '' : 'no licence in the enforcement config' ) : $response['error'],
		);
	}

	/**
	 * Invite a WordPress author to naulon as an author of this site, paid as the id THIS site
	 * emits into its credits (`wp-user-<ID>`). Sent with the site's own key, so the control plane
	 * takes the tenant from the key and never from us.
	 *
	 * Returns null on success, a WP_Error otherwise — an administrator pressed a button and is
	 * owed an answer, unlike the request-path calls above which degrade to serving the page.
	 *
	 * @param string $email     The author's address; naulon emails the invitation there.
	 * @param string $author_id The payee id, `Naulon_Access::author_id()`.
	 * @param string $inviter   The approving administrator's address — the invitation names them.
	 * @return WP_Error|null
	 */
	public function invite_author( $email, $author_id, $inviter ) {
		// No tenant id: the key already names it, and the control plane refuses any other. This
		// plugin has never stored one, and inventing a place to keep it would only create a value
		// that can go stale against the key beside it.
		$res = $this->request(
			'POST',
			'/_naulon/members',
			array(
				'email'        => $email,
				'authorId'     => $author_id,
				'inviterEmail' => $inviter,
			),
			self::TIMEOUT_ADMIN
		);
		if ( ! empty( $res['ok'] ) ) {
			return null;
		}
		// The two an administrator can act on, named. Everything else keeps the transport message.
		if ( 403 === (int) $res['status'] ) {
			return new WP_Error( 'naulon_forbidden', __( 'This site\'s naulon key may not invite authors. Reconnect it from Setup to pick up the permission.', 'naulon' ) );
		}
		if ( 409 === (int) $res['status'] ) {
			return new WP_Error( 'naulon_conflict', __( 'naulon already has an author with that id or address for this site.', 'naulon' ) );
		}
		return new WP_Error( 'naulon_invite_failed', $res['error'] ? $res['error'] : __( 'naulon refused the invitation.', 'naulon' ) );
	}

	/**
	 * One HTTP call. Never throws.
	 *
	 * @param string     $method  HTTP method.
	 * @param string     $path    Path beginning with '/'.
	 * @param array|null $body    JSON body, or null.
	 * @param int        $timeout Seconds.
	 * @param string|null $key    Override key (rotation), else the stored one.
	 * @param string|null $base   Override base URL (validating a pasted self-host gate URL before
	 *                            it is stored), else the configured one.
	 * @param array       $extra_headers Additional headers this one call sends, name => value.
	 * @return array {ok:bool, status:int, body:array|null, error:string, free_reason?:string}
	 */
	private function request( $method, $path, $body, $timeout, $key = null, $base = null, array $extra_headers = array() ) {
		$api_key = null === $key ? Naulon_Settings::credential() : $key;
		$url     = ( null === $base ? Naulon_Settings::api_base() : untrailingslashit( $base ) ) . $path;

		$headers = array( 'Accept' => 'application/json' );
		if ( '' !== $api_key ) {
			$headers['Authorization'] = 'Bearer ' . $api_key;
		}
		foreach ( $extra_headers as $name => $value ) {
			$headers[ $name ] = $value;
		}
		$args = array(
			'method'  => $method,
			'timeout' => $timeout,
			'headers' => $headers,
			// A control-plane call must never be answered by a redirect we blindly follow.
			'redirection' => 0,
		);
		if ( null !== $body ) {
			$args['headers']['Content-Type'] = 'application/json';
			$args['body']                    = wp_json_encode( $body );
		}

		$response = wp_remote_request( $url, $args );
		if ( is_wp_error( $response ) ) {
			return array(
				'ok'     => false,
				'status' => 0,
				'body'   => null,
				'error'  => $response->get_error_message(),
			);
		}

		$status = (int) wp_remote_retrieve_response_code( $response );
		$raw    = wp_remote_retrieve_body( $response );
		$parsed = ( '' === $raw ) ? null : json_decode( $raw, true );
		if ( ! is_array( $parsed ) ) {
			$parsed = null;
		}

		return array(
			'ok'          => $status >= 200 && $status < 300,
			'status'      => $status,
			'body'        => $parsed,
			'error'       => '',
			// Why a quote's 204 is free, when the gate says: `rule` for a page under the
			// publisher's free path rule. Empty on every other answer.
			'free_reason' => strtolower( trim( (string) wp_remote_retrieve_header( $response, 'naulon-free-reason' ) ) ),
		);
	}
}
