## La sección de naulon en el panel de información de Zotero, el menú emergente de selección del lector y los ajustes.

naulon-section-header =
    .label = naulon
naulon-section-sidenav =
    .tooltiptext = naulon
naulon-summary =
    { $count ->
        [0] Sin pasajes fijados
        [one] 1 pasaje fijado
       *[other] { $count } pasajes fijados
    }

## Menú emergente del lector

naulon-pin-button = Fijar para naulon
naulon-pinned = Fijado. Escribe en la sección de naulon la frase para la que citas este pasaje.
naulon-pin-again = Este pasaje ya está fijado.
naulon-pin-no-parent = Este archivo no está dentro de un artículo de tu biblioteca. Archívalo bajo su elemento para fijar un pasaje.
naulon-pin-no-work = Este elemento no tiene DOI ni ID de arXiv, PubMed o PMC, así que naulon no puede encontrar el artículo. Añade uno al elemento.
naulon-pin-too-long = Ese pasaje es demasiado largo para fijarlo. naulon lee hasta 1.200 caracteres.
naulon-pin-empty = Selecciona algo de texto para fijarlo.
naulon-pin-read-only = No puedes añadir notas a esta biblioteca, así que el pasaje no se puede fijar aquí.

## Sección del panel de información

naulon-connect-lead = Conecta naulon para comprobar que este artículo dice lo que citas de él.
naulon-connect = Conectar con naulon
naulon-connecting = Termina de iniciar sesión en naulon en tu navegador.
naulon-server-off = El servidor local de Zotero está desactivado, y naulon inicia sesión a través de él. Actívalo en los ajustes avanzados de Zotero.
naulon-empty = Selecciona un pasaje en el PDF y elige Fijar para naulon.
naulon-page = p. { $page }
naulon-sentence-label = Tu frase
naulon-sentence-placeholder =
    .placeholder = La frase para la que citas este pasaje
naulon-check = Comprobar
naulon-check-again = Revisar otra vez
naulon-checking = Leyendo el artículo…
naulon-checked = Comprobado.
naulon-remove = Quitar
naulon-removed = Movido a la papelera.
naulon-credit-note = Cada comprobación usa un crédito de investigación. Volver a comprobar una frase que ya comprobaste es gratis.
naulon-read-only = Esta biblioteca es de solo lectura, así que sus pasajes fijados no se pueden comprobar ni modificar aquí.
naulon-seal = Sellar como archivo de bloqueo
naulon-seal-help = Al sellar, naulon guarda cada frase fijada y su valoración en un archivo de bloqueo.
naulon-seal-needs-sentence = Escribe una frase para un pasaje fijado y podrás sellarlo como archivo de bloqueo.
naulon-sealing = Sellando…
naulon-sealed-now = Sellado.
naulon-sealed =
    Sellado el { $date }, { $sentences ->
        [one] 1 frase
       *[other] { $sentences } frases
    }.
naulon-open-draft = Abrir en naulon
naulon-in-review =
    Este borrador se editó en naulon, así que { $changes ->
        [one] 1 cambio espera
       *[other] { $changes } cambios esperan
    } tu revisión allí.

naulon-sentence-too-short = Escribe una frase completa de al menos 12 caracteres.
naulon-sentence-too-long = Mantén la frase por debajo de 500 caracteres.
naulon-sentence-question = Una pregunta no afirma nada que comprobar. Escríbela como una afirmación.

## Valoraciones, con las mismas palabras que usa naulon

naulon-grade-supports = Respalda
naulon-grade-partly = Respalda en parte
naulon-grade-does_not_support = No respalda
naulon-grade-contradicts = Contradice
naulon-grade-cannot_assess = No se puede evaluar
naulon-grade-unsettled = No se pudo verificar
naulon-says-supports = El artículo dice esto.
naulon-says-partly = El artículo dice parte de esto.
naulon-says-does-not-support = No encontramos en el texto completo ningún pasaje que lo diga.
naulon-says-contradicts = El artículo dice otra cosa.
naulon-reason-not-held = No tenemos este artículo, así que no podemos comprobar la frase con él.
naulon-reason-no-text = No tenemos el texto completo de este artículo, así que no podemos comprobar la frase con él.
naulon-reason-no-open-copy = Este artículo no tiene ninguna copia en acceso abierto que podamos mostrar, así que no podemos comprobar la frase con él.
naulon-reason-unknown-paper = Ningún índice que consultamos conoce esta referencia. Revísala: una referencia mal escrita o inventada se ve así.
naulon-reason-unresolved = No pudimos consultar este artículo ahora, así que todavía no se sabe nada de él. Inténtalo de nuevo en un minuto.
naulon-reason-abstract-only = Solo leímos el resumen de este artículo, y no lo dice. El texto completo puede decirlo.
naulon-reason-retracted = Este artículo está retractado, así que no puede respaldar la frase.
naulon-reason-withdrawn = Este artículo está retirado, así que no puede respaldar la frase.
naulon-reason-not-a-paper = No es un artículo sino un libro, un capítulo, un informe o una página web, así que no comprobamos frases con él.
naulon-reason-wrong-work = El DOI o el ID de esta referencia lleva a otro artículo, así que no comprobamos la frase con él. Corrige la referencia y vuelve a comprobarla.
naulon-reason-ungrounded = La lectura se apoyó en palabras que este artículo no contiene, así que no damos una valoración. Vuelve a comprobarlo.
naulon-reason-unsettled = Dos lecturas independientes no coinciden en si este artículo respalda la frase, así que no damos una valoración. Lee el artículo y decide.

## Por qué una comprobación o un sellado no se completó

naulon-refused-reconnect = Tu conexión con naulon ha terminado. Vuelve a conectarte.
naulon-refused-allow-checks = Las comprobaciones gastan créditos de investigación, así que naulon te pide que las permitas antes para esta app.
naulon-refused-allow-checks-link = Permitir comprobaciones en naulon
naulon-refused-allow-drafts = Sellar escribe un borrador en naulon, y esta conexión no lo permite. Vuelve a conectarte y permite cambios en tus borradores.
naulon-refused-allow-drafts-link = Volver a conectar
naulon-refused-no-credits = Ya no te quedan créditos de investigación.
naulon-refused-no-credits-link = Añadir créditos
naulon-refused-rate-limited =
    Has comprobado muchas frases en esta hora. Inténtalo de nuevo en { $minutes ->
        [one] 1 minuto
       *[other] { $minutes } minutos
    }.
naulon-refused-busy = naulon está ocupado. Inténtalo de nuevo en un minuto.
naulon-refused-unavailable = La comprobación no terminó. Inténtalo de nuevo.
naulon-refused-offline = Zotero no pudo conectar con naulon. Revisa tu conexión e inténtalo de nuevo.
naulon-refused-not-offered = naulon no ofrece esta comprobación ahora mismo.
naulon-refused-invalid = naulon no pudo leer esta solicitud. Actualiza el complemento e inténtalo de nuevo.
naulon-refused-too-large = Esto es más de lo que naulon acepta de una vez.

## Notas que escribe el complemento

naulon-note-heading = Fijado para naulon
naulon-note-page = Página
naulon-note-sentence = Tu frase
naulon-note-grade = Última comprobación
naulon-lock-heading = Sellado en naulon
naulon-lock-open = Abrir el archivo de bloqueo

## Página de inicio de sesión, que se muestra en tu navegador

naulon-callback-title = naulon para Zotero
naulon-callback-ok = Zotero está conectado con naulon. Puedes cerrar esta pestaña.
naulon-callback-failed = Zotero no pudo conectar con naulon. Vuelve a Zotero y conéctate de nuevo.
naulon-callback-expired = Este inicio de sesión ha caducado. Vuelve a Zotero y conéctate de nuevo.

## Ajustes

naulon-prefs-title = naulon
naulon-prefs-connected = Conectado a { $origin }.
naulon-prefs-not-connected = Sin conexión.
naulon-prefs-disconnect = Desconectar
naulon-prefs-spend-help = Comprobar una frase gasta tus créditos de investigación, así que naulon te pide que lo permitas para esta app. Para permitir comprobaciones o quitar el acceso de Zotero, abre tus Apps conectadas en naulon.
naulon-prefs-open-apps = Abrir Apps conectadas
