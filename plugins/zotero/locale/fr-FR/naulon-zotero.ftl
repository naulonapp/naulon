## La section naulon du panneau d’informations de Zotero, la fenêtre contextuelle de sélection du lecteur et les réglages.

naulon-section-header =
    .label = naulon
naulon-section-sidenav =
    .tooltiptext = naulon
naulon-summary =
    { $count ->
        [0] Aucun passage épinglé
        [one] 1 passage épinglé
       *[other] { $count } passages épinglés
    }

## Fenêtre contextuelle du lecteur

naulon-pin-button = Épingler pour naulon
naulon-pinned = Épinglé. Écrivez dans la section naulon la phrase pour laquelle vous citez ce passage.
naulon-pin-again = Ce passage est déjà épinglé.
naulon-pin-no-parent = Ce fichier n’est rattaché à aucun article de votre bibliothèque. Rangez-le sous son document pour épingler un passage.
naulon-pin-no-work = Ce document n’a ni DOI ni identifiant arXiv, PubMed ou PMC, naulon ne peut donc pas retrouver l’article. Ajoutez-en un au document.
naulon-pin-too-long = Ce passage est trop long pour être épinglé. naulon lit jusqu’à 1 200 caractères.
naulon-pin-empty = Sélectionnez du texte à épingler.
naulon-pin-read-only = Vous ne pouvez pas ajouter de notes à cette bibliothèque, le passage ne peut donc pas y être épinglé.

## Section du panneau d’informations

naulon-connect-lead = Connectez naulon pour vérifier que cet article dit bien ce que vous citez.
naulon-connect = Se connecter à naulon
naulon-connecting = Terminez la connexion à naulon dans votre navigateur.
naulon-server-off = Le serveur local de Zotero est désactivé, et naulon se connecte par son intermédiaire. Activez-le dans les réglages avancés de Zotero.
naulon-empty = Sélectionnez un passage dans le PDF, puis choisissez Épingler pour naulon.
naulon-page = p. { $page }
naulon-sentence-label = Votre phrase
naulon-sentence-placeholder =
    .placeholder = La phrase pour laquelle vous citez ce passage
naulon-check = Vérifier
naulon-check-again = Analyser à nouveau
naulon-checking = Lecture de l’article…
naulon-checked = Vérifié.
naulon-remove = Retirer
naulon-removed = Déplacé dans la corbeille.
naulon-credit-note = Chaque vérification utilise un crédit de recherche. Vérifier à nouveau une phrase déjà vérifiée est gratuit.
naulon-read-only = Cette bibliothèque est en lecture seule, ses passages épinglés ne peuvent donc pas y être vérifiés ni modifiés.
naulon-seal = Sceller en fichier de verrouillage
naulon-seal-help = En scellant, naulon enregistre chaque phrase épinglée et son évaluation dans un fichier de verrouillage.
naulon-seal-needs-sentence = Écrivez une phrase pour un passage épinglé afin de le sceller en fichier de verrouillage.
naulon-sealing = Scellement…
naulon-sealed-now = Scellé.
naulon-sealed =
    Scellé le { $date }, { $sentences ->
        [one] 1 phrase
       *[other] { $sentences } phrases
    }.
naulon-open-draft = Ouvrir dans naulon
naulon-in-review =
    Ce brouillon a été modifié dans naulon, { $changes ->
        [one] 1 modification attend
       *[other] { $changes } modifications attendent
    } votre relecture là-bas.

naulon-sentence-too-short = Écrivez une phrase complète d’au moins 12 caractères.
naulon-sentence-too-long = Gardez la phrase sous 500 caractères.
naulon-sentence-question = Une question n’affirme rien qu’on puisse vérifier. Écrivez-la sous forme d’affirmation.

## Évaluations, avec les mêmes mots que ceux de naulon

naulon-grade-supports = Étaye
naulon-grade-partly = Étaye en partie
naulon-grade-does_not_support = N’étaye pas
naulon-grade-contradicts = Contredit
naulon-grade-cannot_assess = Impossible à évaluer
naulon-grade-unsettled = Vérification impossible
naulon-says-supports = L’article dit bien cela.
naulon-says-partly = L’article dit une partie de cela.
naulon-says-does-not-support = Nous n’avons trouvé dans le texte intégral aucun passage qui le dise.
naulon-says-contradicts = L’article dit autre chose.
naulon-reason-not-held = Nous ne disposons pas de cet article, nous ne pouvons donc pas y confronter la phrase.
naulon-reason-no-text = Nous ne disposons pas du texte intégral de cet article, nous ne pouvons donc pas y confronter la phrase.
naulon-reason-no-open-copy = Cet article n’a aucune version en libre accès que nous puissions afficher, nous ne pouvons donc pas y confronter la phrase.
naulon-reason-unknown-paper = Aucun index que nous interrogeons ne connaît cette référence. Vérifiez-la : une référence mal saisie ou inventée se présente ainsi.
naulon-reason-unresolved = Nous n’avons pas pu consulter cet article pour l’instant, on n’en sait donc encore rien. Réessayez dans une minute.
naulon-reason-abstract-only = Nous n’avons lu que le résumé de cet article, et il ne le dit pas. Le texte intégral le dit peut-être.
naulon-reason-retracted = Cet article a été rétracté, il ne peut donc pas étayer la phrase.
naulon-reason-withdrawn = Cet article a été retiré, il ne peut donc pas étayer la phrase.
naulon-reason-not-a-paper = Ce n’est pas un article mais un livre, un chapitre, un rapport ou une page web, nous n’y confrontons donc pas la phrase.
naulon-reason-wrong-work = Le DOI ou l’identifiant de cette référence mène à un autre article, nous n’y avons donc pas confronté la phrase. Corrigez la référence, puis vérifiez à nouveau.
naulon-reason-ungrounded = La lecture s’est appuyée sur des mots que cet article ne contient pas, nous ne donnons donc pas d’évaluation. Vérifiez à nouveau.
naulon-reason-unsettled = Deux lectures indépendantes divergent sur le fait que cet article appuie la phrase, nous ne donnons donc pas d’évaluation. Lisez l’article et décidez.

## Pourquoi une vérification ou un scellement n’a pas abouti

naulon-refused-reconnect = Votre connexion à naulon a pris fin. Reconnectez-vous.
naulon-refused-allow-checks = Les vérifications dépensent des crédits de recherche, naulon vous demande donc de les autoriser d’abord pour cette app.
naulon-refused-allow-checks-link = Autoriser les vérifications dans naulon
naulon-refused-allow-drafts = Le scellement écrit un brouillon dans naulon, et cette connexion ne l’autorise pas. Reconnectez-vous et autorisez les modifications de vos brouillons.
naulon-refused-allow-drafts-link = Se reconnecter
naulon-refused-no-credits = Il ne vous reste plus de crédits de recherche.
naulon-refused-no-credits-link = Ajouter des crédits
naulon-refused-rate-limited =
    Vous avez vérifié beaucoup de phrases cette heure. Réessayez dans { $minutes ->
        [one] 1 minute
       *[other] { $minutes } minutes
    }.
naulon-refused-busy = naulon est occupé. Réessayez dans une minute.
naulon-refused-unavailable = La vérification n’a pas abouti. Réessayez.
naulon-refused-offline = Zotero n’a pas pu joindre naulon. Vérifiez votre connexion et réessayez.
naulon-refused-not-offered = naulon ne propose pas cette vérification pour le moment.
naulon-refused-invalid = naulon n’a pas pu lire cette demande. Mettez à jour l’extension et réessayez.
naulon-refused-too-large = C’est plus que ce que naulon accepte en une fois.

## Notes écrites par l’extension

naulon-note-heading = Épinglé pour naulon
naulon-note-page = Page
naulon-note-sentence = Votre phrase
naulon-note-grade = Dernière vérification
naulon-lock-heading = Scellé dans naulon
naulon-lock-open = Ouvrir le fichier de verrouillage

## Page de connexion, affichée dans votre navigateur

naulon-callback-title = naulon pour Zotero
naulon-callback-ok = Zotero est connecté à naulon. Vous pouvez fermer cet onglet.
naulon-callback-failed = Zotero n’a pas pu se connecter à naulon. Revenez dans Zotero et reconnectez-vous.
naulon-callback-expired = Cette connexion a expiré. Revenez dans Zotero et reconnectez-vous.

## Réglages

naulon-prefs-title = naulon
naulon-prefs-connected = Connecté à { $origin }.
naulon-prefs-not-connected = Non connecté.
naulon-prefs-disconnect = Déconnecter
naulon-prefs-spend-help = Vérifier une phrase dépense vos crédits de recherche, naulon vous demande donc de l’autoriser pour cette app. Pour autoriser les vérifications ou retirer l’accès de Zotero, ouvrez vos Apps connectées dans naulon.
naulon-prefs-open-apps = Ouvrir les Apps connectées
