## The naulon section in Zotero's item pane, the reader's selection popup, and the settings pane.

naulon-section-header =
    .label = naulon
naulon-section-sidenav =
    .tooltiptext = naulon
naulon-summary =
    { $count ->
        [0] No pins
        [one] 1 pin
       *[other] { $count } pins
    }

## Reader popup

naulon-pin-button = Pin for naulon
naulon-pinned = Pinned. Write the sentence you cite it for in the naulon section.
naulon-pin-again = This passage is already pinned.
naulon-pin-no-parent = This file is not under a paper in your library. File it under its item to pin a passage.
naulon-pin-no-work = This item has no DOI, arXiv, PubMed or PMC ID, so naulon cannot find the paper. Add one to the item.
naulon-pin-too-long = That passage is too long to pin. naulon reads up to 1,200 characters.
naulon-pin-empty = Select some text to pin.
naulon-pin-read-only = You can’t add notes to this library, so the passage can’t be pinned here.

## Item pane section

naulon-connect-lead = Connect naulon to check that this paper says what you cite it for.
naulon-connect = Connect to naulon
naulon-connecting = Finish signing in to naulon in your browser.
naulon-server-off = Zotero’s local server is off, and naulon signs in through it. Turn it on in Zotero’s Advanced settings.
naulon-empty = Select a passage in the PDF, then choose Pin for naulon.
naulon-page = p. { $page }
naulon-sentence-label = Your sentence
naulon-sentence-placeholder =
    .placeholder = The sentence you cite this passage for
naulon-check = Check
naulon-check-again = Check again
naulon-checking = Reading the paper…
naulon-checked = Checked.
naulon-remove = Remove
naulon-removed = Moved to the trash.
naulon-credit-note = Each check uses one research credit. A sentence you already checked is free to check again.
naulon-read-only = This library is read-only, so its pins can’t be checked or changed here.
naulon-seal = Seal as lockfile
naulon-seal-help = Sealing records each pinned sentence and its grade in a lockfile in naulon.
naulon-seal-needs-sentence = Write a sentence for a pin to seal it as a lockfile.
naulon-sealing = Sealing…
naulon-sealed-now = Sealed.
naulon-sealed =
    Sealed { $date }, { $sentences ->
        [one] 1 sentence
       *[other] { $sentences } sentences
    }.
naulon-open-draft = Open in naulon
naulon-in-review =
    This draft was edited in naulon, so { $changes ->
        [one] 1 change waits
       *[other] { $changes } changes wait
    } for you to review there.

naulon-sentence-too-short = Write a full sentence of at least 12 characters.
naulon-sentence-too-long = Keep the sentence under 500 characters.
naulon-sentence-question = A question makes no claim to check. Write it as a statement.

## Verdicts, the same words naulon uses

naulon-grade-supports = Supports
naulon-grade-partly = Partly supports
naulon-grade-does_not_support = Does not support
naulon-grade-contradicts = Contradicts
naulon-grade-cannot_assess = Cannot assess
naulon-grade-unsettled = Couldn’t verify
naulon-says-supports = The paper says this.
naulon-says-partly = The paper says part of this.
naulon-says-does-not-support = We found no passage in the full text that says this.
naulon-says-contradicts = The paper says otherwise.
naulon-reason-not-held = We don’t hold this paper, so we can’t check the sentence against it.
naulon-reason-no-text = We don’t hold this paper’s full text, so we can’t check the sentence against it.
naulon-reason-no-open-copy = This paper has no open copy we may show, so we can’t check the sentence against it.
naulon-reason-unknown-paper = No index we ask knows this reference. Check it: a mistyped or made-up reference reads like this.
naulon-reason-unresolved = We couldn’t look this paper up just now, so nothing is known about it yet. Try again in a minute.
naulon-reason-abstract-only = We read only this paper’s abstract, and it doesn’t say this. The full text may.
naulon-reason-retracted = This paper is retracted, so it can’t support the sentence.
naulon-reason-withdrawn = This paper is withdrawn, so it can’t support the sentence.
naulon-reason-not-a-paper = This is not a paper but a book, a chapter, a report or a web page, so we don’t check sentences against it.
naulon-reason-wrong-work = This reference’s DOI or ID leads to a different paper, so we didn’t check the sentence against it. Fix the reference and check again.
naulon-reason-ungrounded = The reading pointed to words this paper doesn’t contain, so we give no grade for it. Check again.
naulon-reason-unsettled = Two independent readings disagree on whether this paper backs the sentence, so we give no grade for it. Read the paper and decide.

## Why a check or a seal did not go through

naulon-refused-reconnect = Your connection to naulon has ended. Connect again.
naulon-refused-allow-checks = Checks spend research credits, so naulon asks you to allow them for this app first.
naulon-refused-allow-checks-link = Allow checks in naulon
naulon-refused-allow-drafts = Sealing writes a draft in naulon, and this connection doesn’t allow that. Connect again and allow changes to your drafts.
naulon-refused-allow-drafts-link = Connect again
naulon-refused-no-credits = You have no research credits left.
naulon-refused-no-credits-link = Add credits
naulon-refused-rate-limited =
    You’ve checked a lot of sentences this hour. Try again in { $minutes ->
        [one] 1 minute
       *[other] { $minutes } minutes
    }.
naulon-refused-busy = naulon is busy. Try again in a minute.
naulon-refused-unavailable = The check didn’t finish. Try again.
naulon-refused-offline = Zotero couldn’t reach naulon. Check your connection and try again.
naulon-refused-not-offered = naulon isn’t offering this check right now.
naulon-refused-invalid = naulon couldn’t read this request. Update the plugin and try again.
naulon-refused-too-large = This is more than naulon accepts in one go.

## Notes the plugin writes

naulon-note-heading = Pinned for naulon
naulon-note-page = Page
naulon-note-sentence = Your sentence
naulon-note-grade = Last check
naulon-lock-heading = Sealed in naulon
naulon-lock-open = Open the lockfile

## Sign-in page, shown in your browser

naulon-callback-title = naulon for Zotero
naulon-callback-ok = Zotero is connected to naulon. You can close this tab.
naulon-callback-failed = Zotero couldn’t connect to naulon. Go back to Zotero and connect again.
naulon-callback-expired = This sign-in has expired. Go back to Zotero and connect again.

## Settings

naulon-prefs-title = naulon
naulon-prefs-connected = Connected to { $origin }.
naulon-prefs-not-connected = Not connected.
naulon-prefs-disconnect = Disconnect
naulon-prefs-spend-help = Checking a sentence spends your research credits, so naulon asks you to allow it for this app. To allow checks, or to remove Zotero’s access, open your connected apps in naulon.
naulon-prefs-open-apps = Open connected apps
