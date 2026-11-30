## Zotero の項目ペインにある naulon セクション、リーダーの選択ポップアップ、設定。

naulon-section-header =
    .label = naulon
naulon-section-sidenav =
    .tooltiptext = naulon
naulon-summary =
    { $count ->
        [0] ピン留めなし
       *[other] ピン留め { $count } 件
    }

## リーダーのポップアップ

naulon-pin-button = naulon にピン留め
naulon-pinned = ピン留めしました。この箇所を引用する文を naulon セクションに書いてください。
naulon-pin-again = この箇所はすでにピン留めされています。
naulon-pin-no-parent = このファイルはライブラリ内の論文の下にありません。箇所をピン留めするには、項目の下に入れてください。
naulon-pin-no-work = この項目には DOI、arXiv、PubMed、PMC の ID がないため、naulon は論文を見つけられません。項目にいずれかを追加してください。
naulon-pin-too-long = この箇所は長すぎてピン留めできません。naulon が読めるのは 1,200 文字までです。
naulon-pin-empty = ピン留めするテキストを選択してください。
naulon-pin-read-only = このライブラリにはノートを追加できないため、ここでは箇所をピン留めできません。

## 項目ペインのセクション

naulon-connect-lead = naulon を接続すると、この論文があなたの引用どおりのことを述べているか確認できます。
naulon-connect = naulon に接続
naulon-connecting = ブラウザで naulon へのサインインを完了してください。
naulon-server-off = Zotero のローカルサーバーがオフです。naulon はこれを通じてサインインします。Zotero の詳細設定でオンにしてください。
naulon-empty = PDF で箇所を選択し、「naulon にピン留め」を選んでください。
naulon-page = { $page } ページ
naulon-sentence-label = あなたの文
naulon-sentence-placeholder =
    .placeholder = この箇所を引用する文
naulon-check = 確認する
naulon-check-again = もう一度確認
naulon-checking = 論文を読んでいます…
naulon-checked = 確認しました。
naulon-remove = 削除
naulon-removed = ゴミ箱に移動しました。
naulon-credit-note = 確認 1 回につきリサーチクレジットを 1 つ使います。確認済みの文をもう一度確認するのは無料です。
naulon-read-only = このライブラリは読み取り専用のため、ピン留めした箇所をここで確認したり変更したりできません。
naulon-seal = ロックファイルとして封印
naulon-seal-help = 封印すると、naulon はピン留めした各文とその判定をロックファイルに記録します。
naulon-seal-needs-sentence = ロックファイルとして封印するには、ピン留めした箇所に文を書いてください。
naulon-sealing = 封印しています…
naulon-sealed-now = 封印しました。
naulon-sealed =
    { $date } に封印、{ $sentences ->
       *[other] { $sentences } 文
    }。
naulon-open-draft = naulon で開く
naulon-in-review =
    この下書きは naulon で編集されたため、{ $changes ->
       *[other] { $changes } 件の変更
    }が naulon での確認待ちです。

naulon-sentence-too-short = 12 文字以上の完全な文を書いてください。
naulon-sentence-too-long = 文は 500 文字以内にしてください。
naulon-sentence-question = 疑問文は確認できる主張を含みません。言い切りの文に書き直してください。

## 判定。naulon と同じ言葉を使います

naulon-grade-supports = 裏付けあり
naulon-grade-partly = 一部裏付け
naulon-grade-does_not_support = 裏付けなし
naulon-grade-contradicts = 矛盾
naulon-grade-cannot_assess = 判定不可
naulon-grade-unsettled = 確認不可
naulon-says-supports = 論文にそう書かれています。
naulon-says-partly = 論文には一部だけ書かれています。
naulon-says-does-not-support = 全文の中に、これを述べている箇所は見つかりませんでした。
naulon-says-contradicts = 論文には別のことが書かれています。
naulon-reason-not-held = この論文を保有していないため、文を照らし合わせられません。
naulon-reason-no-text = この論文の全文を保有していないため、文を照らし合わせられません。
naulon-reason-no-open-copy = この論文には表示できる公開版がないため、文を照らし合わせられません。
naulon-reason-unknown-paper = 照会先のどのデータベースにもこの文献が見つかりません。入力ミスや実在しない文献でないかご確認ください。
naulon-reason-unresolved = この論文を今は照会できなかったため、まだ何もわかっていません。1 分ほどしてからもう一度お試しください。
naulon-reason-abstract-only = この論文は抄録のみを読みました。抄録には書かれていませんが、全文には書かれている可能性があります。
naulon-reason-retracted = この論文は撤回されているため、文の裏付けにはなりません。
naulon-reason-withdrawn = この論文は取り下げられているため、文の裏付けにはなりません。
naulon-reason-not-a-paper = これは論文ではなく書籍、章、報告書、ウェブページのいずれかのため、文を照らし合わせません。
naulon-reason-wrong-work = この文献の DOI や ID は別の論文を指しているため、文を照らし合わせていません。文献を直してから、もう一度確認してください。
naulon-reason-ungrounded = 読み取りがこの論文にない文言を根拠に挙げたため、判定は出していません。もう一度確認してください。
naulon-reason-unsettled = 2 つの独立した読み取りで、この論文が文を裏付けているかどうかの判断が分かれたため、判定は出していません。論文を読んで判断してください。

## 確認や封印が完了しなかった理由

naulon-refused-reconnect = naulon との接続が切れました。もう一度接続してください。
naulon-refused-allow-checks = 確認にはリサーチクレジットを使うため、先にこのアプリでの確認を naulon で許可する必要があります。
naulon-refused-allow-checks-link = naulon で確認を許可する
naulon-refused-allow-drafts = 封印すると naulon に下書きが作成されますが、この接続では許可されていません。もう一度接続して、下書きの変更を許可してください。
naulon-refused-allow-drafts-link = もう一度接続
naulon-refused-no-credits = リサーチクレジットが残っていません。
naulon-refused-no-credits-link = クレジットを追加
naulon-refused-rate-limited =
    この 1 時間で多くの文を確認しました。{ $minutes ->
       *[other] { $minutes } 分
    }ほどしてからもう一度お試しください。
naulon-refused-busy = naulon が混み合っています。1 分ほどしてからもう一度お試しください。
naulon-refused-unavailable = 確認が完了しませんでした。もう一度お試しください。
naulon-refused-offline = Zotero から naulon に接続できませんでした。接続を確認して、もう一度お試しください。
naulon-refused-not-offered = naulon は現在この確認を提供していません。
naulon-refused-invalid = naulon がこのリクエストを読み取れませんでした。プラグインを更新して、もう一度お試しください。
naulon-refused-too-large = naulon が一度に受け付けられる量を超えています。

## プラグインが書き込むノート

naulon-note-heading = naulon にピン留め
naulon-note-page = ページ
naulon-note-sentence = あなたの文
naulon-note-grade = 前回の確認
naulon-lock-heading = naulon で封印
naulon-lock-open = ロックファイルを開く

## サインインページ（ブラウザに表示されます）

naulon-callback-title = Zotero 用 naulon
naulon-callback-ok = Zotero が naulon に接続されました。このタブは閉じて構いません。
naulon-callback-failed = Zotero が naulon に接続できませんでした。Zotero に戻って、もう一度接続してください。
naulon-callback-expired = このサインインは期限切れです。Zotero に戻って、もう一度接続してください。

## 設定

naulon-prefs-title = naulon
naulon-prefs-connected = { $origin } に接続済み。
naulon-prefs-not-connected = 未接続。
naulon-prefs-disconnect = 接続を解除
naulon-prefs-spend-help = 文を確認するとリサーチクレジットを使うため、このアプリでの確認を許可する必要があります。確認を許可する場合や Zotero のアクセスを取り消す場合は、naulon で接続済みのアプリを開いてください。
naulon-prefs-open-apps = 接続済みのアプリを開く
