# Neue Jeopardy-Kategorien schreiben

Für jede Season gibt es vier bis sechs geschriebene Kategorien, das Board nimmt davon drei, möglichst unterschiedliche. Sie stehen in `jeopardy-jokes.json`, verpackt, damit niemand beim Durchblättern die Antworten liest. Ohne neue Texte läuft alles weiter: das Board füllt sich dann mit Rätseln aus dem Guckplan.

**Wer mitspielen will, schreibt nicht selbst und lässt sich nichts zeigen.** Am besten macht es jemand, der am Abend nicht mitspielt, oder eine KI (Claude, ChatGPT oder eine andere) mit der Vorlage unten.

## So geht es, einmal je Season

Der beste Zeitpunkt sind die letzten zwei Wochen der Season.

1. Die Liste der Serien holen: `chronicle-lite.json`, dort die Season. Mindestens drei Leute sollten die Serie im Plan haben.
2. Die Vorlage unten mit der Liste an eine KI geben, das Ergebnis als `neu.json` speichern.
3. Einsetzen und prüfen (Node muss installiert sein):

   ```
   node tools/jeopardy-jokes.mjs winter-2027 neu.json
   node --test tests/just-for-fun.test.mjs
   ```

4. Die geänderte `jeopardy-jokes.json` als Pull Request hochladen. In die Beschreibung gehören keine Fragen und keine Antworten.

Eine KI mit Zugriff auf das Repository, zum Beispiel ChatGPT mit Codex, kann alle vier Schritte allein. Dann reicht: „Lies docs/JEOPARDY_WITZE.md und mach das für Winter 2027. Zeig mir keine Fragen.“

`node tools/jeopardy-jokes.mjs winter-2027` ohne Datei zeigt, was drinsteht. Vorsicht, mit allen Antworten.

## Was witzig war und was nicht

- Der Maßstab ist das **Arbeitszeugnis**: eine steife, amtliche Form trifft auf eine völlig verrückte Serie. Der Witz entsteht, weil die Form ernst bleibt. Genauso gut: Beipackzettel, Polizeibericht, Kleinanzeige, Elternabend.
- Keine Fakten abfragen (Studio, Jahr, Folgenzahl). Das macht keinen Spaß.
- Nie dieselbe Aufgabe sechsmal mit einer anderen Serie. Jede Frage braucht ihre eigene Idee.
- **Es muss klar sein, was gesucht ist.** Die Seite schreibt „Gesucht: ein Anime aus eurem Winter 2026“ von selbst dazu. In jedem Text, auch im schwersten, steckt mindestens eine Einzelheit, die nur auf diese eine Serie passt.
- **Jeder Witz wird aufgelöst.** Zu jeder Frage gehören zwei oder drei kurze Erklärungen, damit auch die lachen können, die den Anime nicht gesehen haben. Dazu ein Satz je Kategorie, der das Spielprinzip erklärt.
- Niemanden aus der Gruppe bloßstellen. „Unter Anklage“ wurde deshalb gestrichen.
- Zwei Kategorien sind Tradition und wechseln sich ab, jede zweimal im Jahr und immer mit neuen Fragen: **Ein-Stern-Rezensionen** im Winter und im Sommer, **Arbeitszeugnis** im Frühling und im Herbst. Mindestens drei weitere Kategorien sind neu, damit jede Season anders bleibt.
- Kategorien mit derselben Art von Witz bekommen dieselbe Art (`kind`), zum Beispiel `amt` für Arbeitszeugnis, Polizeibericht und Versicherungsfall. Ein Season-Board nimmt möglichst nur eine davon. Es braucht also mindestens drei verschiedene Arten je Season.

## Schwierigkeit

Die Fragen stehen von leicht nach schwer in der Liste, die letzte ist für 1000 Punkte.

| Feld | So schwer |
| --- | --- |
| 100 | Bekannte Serie. Wer sie gesehen hat, weiß es sofort. |
| 200 bis 400 | Der Witz beschreibt die Handlung, nennt aber nichts Eindeutiges. |
| 500 | Ein Detail, an das man sich erinnern muss. |
| 1000 | Richtig schwer: eine Nebenfigur oder eine einzelne Szene aus einer Serie, die viele gesehen haben. Schwer durch das Detail, nicht weil niemand die Serie kennt. |

Den Tipp für halbe Punkte (Anfangsbuchstaben) baut die Seite selbst dazu.

## Das Format

Eine Liste mit mindestens vier Kategorien, jede mit einem Namen, einer Art (`kind`), einem Satz zum Spielprinzip (`how`) und mindestens sieben Fragen: `[Titel, Frage, { "why": … }]`. Der Titel steht genau so da wie im Guckplan. Eine Serie darf in zwei Kategorien vorkommen, dann aber mit einem anderen Witz. Das Board fragt sie trotzdem nur einmal. `why` erscheint erst mit der Antwort: Paare aus einem Zitat und einem Satz, warum es passt. Das Zitat steht Zeichen für Zeichen so in der Frage, die entscheidende Einzelheit kommt zuletzt. Ein Fake-out steht daneben als `fake`: erst erscheint der falsche Text, dann die echte Frage. Einer oder zwei je Season reichen.

```json
[
  {
    "name": "Arbeitszeugnis",
    "kind": "amt",
    "how": "Ein höfliches Zeugnis für jemanden aus einem Anime. Aus welchem?",
    "clues": [
      ["Death Note", "„Er führte seine Listen stets sorgfältig. Die Zahl der Kunden ging in dieser Zeit stark zurück.“", { "why": [["seine Listen", "Wer im Notizbuch steht, stirbt."], ["Die Zahl der Kunden ging", "Die Kunden waren seine Opfer."]] }],
      ["Naruto", "Verwechslung, das war der Praktikant. Hier das richtige:\n„Er teilte sich die Arbeit gern auf, meist auf über hundert Personen.“", { "why": [["auf über hundert Personen", "Naruto kämpft mit Schattendoppelgängern."]], "fake": "„Er war stets pünktlich und ruhig.“" }]
    ]
  }
]
```

## Vorlage für eine KI

Alles kopieren und unten die Serien eintragen.

```
Schreib vier Kategorien für ein Anime-Jeopardy unter Freunden. Sprache: Deutsch, locker, kurze Sätze.
Die Spieler lesen einen Text und raten, welche Serie gemeint ist.

Form: Jede Kategorie ahmt eine Textsorte aus dem Alltag nach, am besten eine steife und amtliche. Der Text bleibt
ernst, obwohl der Inhalt verrückt ist. Beispiel aus einem Arbeitszeugnis (Death Note): „Er führte seine Listen
stets sorgfältig. Die Zahl der Kunden ging in dieser Zeit stark zurück.“

Regeln:
- Vier Kategorien: eine Tradition (Winter und Sommer „Ein-Stern-Rezensionen“, kind: netz; Frühling und Herbst
  „Arbeitszeugnis“, kind: amt) und drei neue mit anderer Art von Witz. Diese Namen gibt es
  schon: [HIER DIE NAMEN EINTRAGEN]
- „kind“ ist ein Wort für die Art, zum Beispiel amt, anzeige, brief, dialog, liste, zeitung. Jede Kategorie eine andere.
- Je Kategorie sieben Fragen, von leicht nach schwer. Die erste ist für alle lösbar, die die Serie kennen. Die
  letzte zählt 1000 Punkte und ist richtig schwer: eine Nebenfigur oder eine einzelne Szene, ohne eindeutiges Stichwort.
- Jede Frage hat ihre eigene Idee und ein bis vier Sätze. Nie dieselbe Aufgabe mit einer anderen Serie.
- In jeder Frage steckt mindestens eine Einzelheit, die nur auf diese eine Serie passt. Auch andere Serien der Liste
  dürfen nicht als Lösung taugen.
- Keine Titel, Figurennamen oder Teile davon in der Frage. Keine reinen Faktenfragen.
- Jede Serie nur einmal, wenn es genug Serien gibt. Nur Serien aus der Liste, die Titel genau so geschrieben.
- Prüf jede Einzelheit im Internet nach. Was du nicht belegen kannst, lass weg. Keine Spoiler zum Ende der Serie.
- Keine Witze über Suizid, sexuelle Gewalt oder echte Personen aus der Gruppe.
- „how“ ist ein kurzer Satz, der das Spielprinzip der Kategorie erklärt.
- „why“ löst den Witz auf, für alle, die den Anime nicht kennen: zwei oder drei Paare [Zitat, Erklärung]. Das Zitat
  steht wortwörtlich so in der Frage, die Erklärung ist ein kurzer Satz. Die entscheidende Einzelheit kommt zuletzt.
- In ein oder zwei Fragen ein Fake-out: zusätzlich "fake": "falscher Text", der zuerst erscheint. Die echte
  Frage beginnt dann mit einem Satz wie „Verwechslung, hier das richtige:“.

Gib nur JSON aus, in dieser Form:
[{"name": "Kategorie", "kind": "amt", "how": "Ein Satz", "clues": [["Titel", "Frage", {"why": [["Zitat", "Erklärung"]]}],
["Titel", "Frage", {"why": [["Zitat", "Erklärung"]], "fake": "falscher Text"}]]}]

Die Serien der Season:
[HIER DIE TITEL EINTRAGEN]
```

Die Namen, die es schon gibt: Ein-Stern-Rezensionen, Kleinanzeigen, Liebes Dr.-Sommer-Team, Emoji-Kino, Tinder-Profile, Elternabend, Packungsbeilage, Mama erklärt Anime, Urlaubsgrüße, Stellenanzeigen, Es ist kompliziert, Aus dem Gruppenchat, Polizeibericht, Arbeitszeugnis, Versicherungsfall, gutefrage.net, Google-Suchverlauf, Der Postillon, Die Synchronsprecher sind krank, Bemerkungen im Zeugnis. Neue Namen hier ergänzen.

## Besondere Kategorien

**Google-Suchverlauf:** Mit `"steps": true` neben `kind` erscheint die Frage Zeile für Zeile. Die erste Suche ist völlig absurd, die letzte macht die Serie ziemlich eindeutig. Buzzern darf man jederzeit, Abzug gibt es keinen. Beginnt jede Zeile mit einer Uhrzeit (`07:02 notizbuch kaufen`), sieht die Frage aus wie ein echter Suchverlauf.

**Die Synchronsprecher sind krank:** Auf dem Bildschirm steht ein Dialog für zwei. Wo `({r})` hinter einer Rolle steht, setzt die Seite für jedes Board eine zufällige Regieanweisung ein. Zwei Leute lesen sie laut vor, die Spielleitung gibt den Buzzer erst danach frei. Raten dürfen alle, auch die beiden. Am besten lesen die, die das Feld gewählt haben und die gerade hinten liegen.
