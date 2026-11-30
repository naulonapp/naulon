## Der naulon-Bereich im Informationsfenster von Zotero, das Auswahl-Popup im Reader und die Einstellungen.

naulon-section-header =
    .label = naulon
naulon-section-sidenav =
    .tooltiptext = naulon
naulon-summary =
    { $count ->
        [0] Keine markierten Stellen
        [one] 1 markierte Stelle
       *[other] { $count } markierte Stellen
    }

## Reader-Popup

naulon-pin-button = Für naulon markieren
naulon-pinned = Markiert. Schreiben Sie im naulon-Bereich den Satz, für den Sie die Stelle zitieren.
naulon-pin-again = Diese Stelle ist bereits markiert.
naulon-pin-no-parent = Diese Datei gehört zu keinem Paper in Ihrer Bibliothek. Ordnen Sie sie einem Eintrag zu, um eine Stelle zu markieren.
naulon-pin-no-work = Dieser Eintrag hat keine DOI, arXiv-, PubMed- oder PMC-ID, daher kann naulon das Paper nicht finden. Ergänzen Sie eine davon im Eintrag.
naulon-pin-too-long = Diese Stelle ist zu lang zum Markieren. naulon liest bis zu 1.200 Zeichen.
naulon-pin-empty = Wählen Sie zuerst Text aus, den Sie markieren möchten.
naulon-pin-read-only = In dieser Bibliothek können Sie keine Notizen hinzufügen, deshalb lässt sich die Stelle hier nicht markieren.

## Bereich im Informationsfenster

naulon-connect-lead = Verbinden Sie naulon, um zu prüfen, ob dieses Paper sagt, wofür Sie es zitieren.
naulon-connect = Mit naulon verbinden
naulon-connecting = Schließen Sie die Anmeldung bei naulon in Ihrem Browser ab.
naulon-server-off = Der lokale Server von Zotero ist ausgeschaltet, und naulon meldet sich darüber an. Schalten Sie ihn in den erweiterten Einstellungen von Zotero ein.
naulon-empty = Wählen Sie eine Stelle im PDF aus und klicken Sie dann auf „Für naulon markieren“.
naulon-page = S. { $page }
naulon-sentence-label = Ihr Satz
naulon-sentence-placeholder =
    .placeholder = Der Satz, für den Sie diese Stelle zitieren
naulon-check = Prüfen
naulon-check-again = Erneut prüfen
naulon-checking = Das Paper wird gelesen …
naulon-checked = Geprüft.
naulon-remove = Entfernen
naulon-removed = In den Papierkorb verschoben.
naulon-credit-note = Jede Prüfung verbraucht ein Recherche-Credit. Einen Satz, den Sie schon geprüft haben, können Sie kostenlos erneut prüfen.
naulon-read-only = Diese Bibliothek ist schreibgeschützt, deshalb lassen sich ihre markierten Stellen hier nicht prüfen oder ändern.
naulon-seal = Als Lockfile versiegeln
naulon-seal-help = Beim Versiegeln hält naulon jeden markierten Satz und seine Bewertung in einem Lockfile fest.
naulon-seal-needs-sentence = Schreiben Sie zu einer markierten Stelle einen Satz, um sie als Lockfile zu versiegeln.
naulon-sealing = Wird versiegelt …
naulon-sealed-now = Versiegelt.
naulon-sealed =
    Versiegelt am { $date }, { $sentences ->
        [one] 1 Satz
       *[other] { $sentences } Sätze
    }.
naulon-open-draft = In naulon öffnen
naulon-in-review =
    Dieser Entwurf wurde in naulon bearbeitet, daher { $changes ->
        [one] wartet 1 Änderung
       *[other] warten { $changes } Änderungen
    } dort auf Ihre Durchsicht.

naulon-sentence-too-short = Schreiben Sie einen vollständigen Satz mit mindestens 12 Zeichen.
naulon-sentence-too-long = Halten Sie den Satz unter 500 Zeichen.
naulon-sentence-question = Eine Frage stellt keine Behauptung auf, die sich prüfen ließe. Formulieren Sie sie als Aussage.

## Bewertungen, mit denselben Worten wie in naulon

naulon-grade-supports = Stützt
naulon-grade-partly = Stützt teilweise
naulon-grade-does_not_support = Stützt nicht
naulon-grade-contradicts = Widerspricht
naulon-grade-cannot_assess = Nicht beurteilbar
naulon-grade-unsettled = Ohne Ergebnis
naulon-says-supports = Das Paper sagt das.
naulon-says-partly = Das Paper sagt einen Teil davon.
naulon-says-does-not-support = Im Volltext haben wir keine Stelle gefunden, an der das steht.
naulon-says-contradicts = Das Paper sagt etwas anderes.
naulon-reason-not-held = Uns liegt dieses Paper nicht vor, deshalb können wir den Satz nicht damit abgleichen.
naulon-reason-no-text = Uns liegt der Volltext dieses Papers nicht vor, deshalb können wir den Satz nicht damit abgleichen.
naulon-reason-no-open-copy = Von diesem Paper gibt es keine offene Fassung, die wir zeigen dürfen, deshalb können wir den Satz nicht damit abgleichen.
naulon-reason-unknown-paper = Kein Verzeichnis, das wir abfragen, kennt diese Quelle. Prüfen Sie sie: So sieht eine vertippte oder erfundene Quelle aus.
naulon-reason-unresolved = Wir konnten dieses Paper gerade nicht nachschlagen, deshalb ist noch nichts darüber bekannt. Versuchen Sie es in einer Minute erneut.
naulon-reason-abstract-only = Wir haben nur das Abstract dieses Papers gelesen, und dort steht das nicht. Im Volltext kann es stehen.
naulon-reason-retracted = Dieses Paper wurde zurückgezogen und kann den Satz deshalb nicht stützen.
naulon-reason-withdrawn = Dieses Paper wurde zurückgenommen und kann den Satz deshalb nicht stützen.
naulon-reason-not-a-paper = Das ist kein Paper, sondern ein Buch, ein Kapitel, ein Bericht oder eine Webseite, deshalb gleichen wir keinen Satz damit ab.
naulon-reason-wrong-work = Die DOI oder ID dieser Quelle führt zu einer anderen Arbeit, deshalb haben wir den Satz nicht damit abgeglichen. Korrigieren Sie die Quelle und prüfen Sie erneut.
naulon-reason-ungrounded = Die Prüfung stützte sich auf Worte, die in diesem Paper nicht stehen, deshalb geben wir keine Bewertung ab. Prüfen Sie erneut.
naulon-reason-unsettled = Zwei unabhängige Prüfungen sind uneins, ob dieses Paper den Satz stützt, deshalb geben wir keine Bewertung ab. Lesen Sie das Paper und entscheiden Sie selbst.

## Warum eine Prüfung oder Versiegelung nicht durchgegangen ist

naulon-refused-reconnect = Ihre Verbindung zu naulon wurde beendet. Verbinden Sie sich erneut.
naulon-refused-allow-checks = Prüfungen verbrauchen Recherche-Credits, deshalb müssen Sie sie in naulon zuerst für diese App erlauben.
naulon-refused-allow-checks-link = Prüfungen in naulon erlauben
naulon-refused-allow-drafts = Das Versiegeln schreibt einen Entwurf in naulon, und diese Verbindung erlaubt das nicht. Verbinden Sie sich erneut und erlauben Sie Änderungen an Ihren Entwürfen.
naulon-refused-allow-drafts-link = Erneut verbinden
naulon-refused-no-credits = Sie haben keine Recherche-Credits mehr.
naulon-refused-no-credits-link = Credits hinzufügen
naulon-refused-rate-limited =
    Sie haben in dieser Stunde sehr viele Sätze geprüft. Versuchen Sie es in { $minutes ->
        [one] 1 Minute
       *[other] { $minutes } Minuten
    } erneut.
naulon-refused-busy = naulon ist ausgelastet. Versuchen Sie es in einer Minute erneut.
naulon-refused-unavailable = Die Prüfung wurde nicht abgeschlossen. Versuchen Sie es erneut.
naulon-refused-offline = Zotero konnte naulon nicht erreichen. Prüfen Sie Ihre Verbindung und versuchen Sie es erneut.
naulon-refused-not-offered = naulon bietet diese Prüfung gerade nicht an.
naulon-refused-invalid = naulon konnte diese Anfrage nicht lesen. Aktualisieren Sie das Plug-in und versuchen Sie es erneut.
naulon-refused-too-large = Das ist mehr, als naulon auf einmal annimmt.

## Notizen, die das Plug-in schreibt

naulon-note-heading = Für naulon markiert
naulon-note-page = Seite
naulon-note-sentence = Ihr Satz
naulon-note-grade = Letzte Prüfung
naulon-lock-heading = In naulon versiegelt
naulon-lock-open = Lockfile öffnen

## Anmeldeseite, die in Ihrem Browser erscheint

naulon-callback-title = naulon für Zotero
naulon-callback-ok = Zotero ist mit naulon verbunden. Sie können diesen Tab schließen.
naulon-callback-failed = Zotero konnte sich nicht mit naulon verbinden. Kehren Sie zu Zotero zurück und verbinden Sie sich erneut.
naulon-callback-expired = Diese Anmeldung ist abgelaufen. Kehren Sie zu Zotero zurück und verbinden Sie sich erneut.

## Einstellungen

naulon-prefs-title = naulon
naulon-prefs-connected = Verbunden mit { $origin }.
naulon-prefs-not-connected = Nicht verbunden.
naulon-prefs-disconnect = Trennen
naulon-prefs-spend-help = Beim Prüfen eines Satzes werden Ihre Recherche-Credits verbraucht, deshalb müssen Sie es in naulon für diese App erlauben. Um Prüfungen zu erlauben oder den Zugriff von Zotero zu entfernen, öffnen Sie Ihre verbundenen Apps in naulon.
naulon-prefs-open-apps = Verbundene Apps öffnen
