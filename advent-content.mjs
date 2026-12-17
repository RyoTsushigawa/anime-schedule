export const sample = {
  type: 'prompt',
  title: 'Eure Anime-WG',
  text: 'Eine gemeinsame WG, drei freie Zimmer: Welche drei Anime-Figuren dürfen einziehen? Eine Person muss den Putzplan tatsächlich ernst nehmen.',
  note: 'Nur ein Probetürchen – aber eure Antworten sind schon für alle sichtbar. Ab 1. Dezember beginnt hier eine Geschichte, die ihr mit euren Antworten weiterschreibt.'
};
export const doors = [
  {
    type: 'prompt',
    title: 'Prolog · Die wichtigste Nebenquest',
    text: 'Ihr zieht morgen gemeinsam in eine Anime-Welt. Wer packt die Snacks ein, wer liest die Questbeschreibung – und wer drückt sofort auf „Überspringen“?',
    note: 'Eure Antworten heute sind der Anfang einer Geschichte. Jedes Kapitel der nächsten Tage baut auf dem vorigen auf.'
  },
  {
    type: 'prompt',
    title: 'Kapitel 1 · Ankunft',
    text: 'Im Prolog habt ihr eure Rollen verteilt. Jetzt öffnet sich das Portal: Ihr landet mitten in einer Anime-Welt. Welche ist es – und welche eine Regel dieser Welt wird für eure Runde am schnellsten zum Problem?',
    note: 'Die Welt mit den meisten Stimmen ist ab jetzt der Schauplatz eurer Nebenquest. Die nächsten Kapitel spielen dort.'
  },
  {
    type: 'challenge',
    title: 'Die Gildenkarte',
    text: 'Die Gilde will eure Klassen wissen: Heilerin, Tank, Barde, Stratege, Dieb oder etwas ganz Eigenes. Gib dir selbst und einer anderen Person aus der Runde eine Klasse – und begründe beide mit etwas, das ihr wirklich zusammen erlebt habt.',
    note: 'Wer einer anderen Person eine Klasse gibt, darf nicht dieselbe wählen, die diese sich selbst gegeben hat.'
  },
  {
    type: 'prompt',
    title: 'Kapitel 2 · Das erste Lager',
    text: 'Die Nacht bricht herein. Aus eurer echten Welt dürft ihr nur fünf Gegenstände behalten – für die ganze Gruppe zusammen. Welche fünf, und wer trägt was?',
    note: 'Denkt mit: Was wird in dieser Welt wirklich gebraucht, und wer aus eurer Runde vergisst sonst garantiert das Ladekabel?'
  },
  {
    type: 'quiz',
    title: 'Eine Reise, die vorbei ist',
    text: 'Frieren beginnt erst, nachdem die Heldengruppe den Dämonenkönig besiegt hat. Wie lange war die Gruppe um Himmel gemeinsam unterwegs?',
    options: ['Zehn Jahre', 'Fünfzig Jahre', 'Achtzig Jahre'],
    answer: 0,
    explanation:
      'Zehn Jahre. Für Frieren eine kurze Episode – fünfzig Jahre sind erst der Abstand bis zum nächsten Meteorschauer.'
  },
  {
    type: 'challenge',
    title: 'Nikolaus im Guckplan',
    text: 'Stellt einer Anime-Figur einen imaginären Stiefel vor die Tür: Welche drei Dinge legt ihr hinein?',
    note: 'Die anderen erraten die Figur anhand eurer Geschenke.'
  },
  {
    type: 'prompt',
    title: 'Ein Opening für unsere Runde',
    text: 'Welches Anime-Opening wäre der perfekte Titelsong für eure Gruppe?',
    note: 'Ein Vorschlag pro Person. Summen ist erlaubt, musikalisches Talent nicht erforderlich.'
  },
  {
    type: 'quiz',
    title: 'Kapitel 3 · Das Rätsel am Tor',
    text: 'Ein Torwächter lässt euch nur mit der richtigen Antwort durch: „Ich werde jede Season länger. Alle versprechen, mich anzufangen. Fast niemand kommt je bei mir an. Was bin ich?“',
    options: ['Die Plan-to-Watch-Liste', 'Ein Filler-Arc', 'Das Ending'],
    answer: 0,
    explanation: 'Die Plan-to-Watch-Liste. Der Wächter nickt verständnisvoll – seine eigene hat über 400 Einträge.'
  },
  {
    type: 'prompt',
    title: 'Kapitel 4 · Der Doppelgänger',
    text: 'Am Morgen ist eine Person aus eurer Runde durch einen Doppelgänger ersetzt. Stellt eine Frage, die nur das echte Gruppenmitglied beantworten kann – etwas, das nur ihr als Runde wisst.',
    note: 'Keine Namen nötig. Die anderen dürfen in ihren Antworten raten, wem die Frage gilt.'
  },
  {
    type: 'prompt',
    title: 'Der gemütlichste Filler',
    text: 'Eure Lieblingsfiguren bekommen eine völlig harmlose Filler-Folge. Was machen sie: backen, einen Spieleabend veranstalten oder etwas ganz anderes?',
    note: 'Heute darf wirklich einmal nichts explodieren.'
  },
  {
    type: 'challenge',
    title: 'Die Gilden-Statistik',
    text: 'Der Schreiber der Gilde will eure Bilanz: Schätzt, wie viele Folgen eure Runde in dieser Season zusammen geschaut hat – und welche Serie dabei die meisten Folgen beigetragen hat.',
    note: 'Begründet eure Schätzung in einem Satz. Die Auflösung steht im Anime Wrapped.'
  },
  {
    type: 'challenge',
    title: 'Ein Titel aus dem Baukasten',
    text: 'Erfindet gemeinsam den längsten Isekai-Titel. Jede Person ergänzt genau einen Satzteil.',
    note: 'Die Teile stehen in der Reihenfolge, in der ihr sie speichert, als ein Titel unter „Antworten der Runde“ und aktualisieren sich von selbst. Wer seinen Teil später ändert, rutscht ans Ende.',
    chain: true
  },
  {
    type: 'prompt',
    title: 'Kapitel 5 · Das Dorf ohne Openings',
    text: 'In diesem Dorf sind Openings verboten. Die Ältesten lassen euch nur bleiben, wenn ihr eure Gruppe ohne Musik vorstellt: Erzählt in höchstens drei Sätzen, wie eure Runde zusammengefunden hat – als dramatische Prolog-Erzählung.',
    note: 'Übertreiben ausdrücklich erwünscht. „Es war einmal ein Google Sheet …“ ist ein guter Anfang.'
  },
  {
    type: 'quiz',
    title: 'Ein vorläufiger Name',
    text: 'Wie heißt das Gerät in Steins;Gate, mit dem Okabe und seine Freunde Nachrichten in die Vergangenheit schicken?',
    options: ['Phone Microwave (Name noch offen)', 'D-Mail-Box', 'Divergenz-Ofen'],
    answer: 0,
    explanation:
      'Die „Phone Microwave (name subject to change)“. Ein Name, der nie geändert wurde – wie so mancher Arbeitstitel im Guckplan.'
  },
  {
    type: 'challenge',
    title: 'Kapitel 6 · Der Fluch des Cliffhangers',
    text: 'Der Endgegner dieses Kapitels ist der Fluch des ewigen Cliffhangers. Er fällt nur, wenn eure Runde eine Serie nennt, die wirklich alle von euch bis zur letzten Folge geschaut haben. Findet sie.',
    note: 'Schwerer als gedacht: Jede Person prüft für sich. Gibt es keine, schlagt eine vor, die ihr gemeinsam beenden wollt.'
  },
  {
    type: 'prompt',
    title: 'Ein gemütlicher Gast',
    text: 'Welche Anime-Figur würdet ihr zu einem ruhigen Winterabend einladen – und was würdet ihr zusammen machen?',
    note: 'Wählt nach guter Gesellschaft, nicht nach Kampfstärke.'
  },
  {
    type: 'challenge',
    title: 'Steckbrief ohne Namen',
    text: 'Beschreibe eine Person aus eurer Runde als Anime-Figur: Rolle in der Gruppe, Spezialfähigkeit und eine typische Catchphrase. Ohne Namen.',
    note: 'Die anderen raten in ihren Antworten, wer gemeint ist. Nur liebevolle Steckbriefe.'
  },
  {
    type: 'prompt',
    title: 'Kapitel 7 · Die Abzweigung',
    text: 'Zwei Wege: Links ein Isekai-Abkürzungsportal – schnell, aber eine Person kommt als Schleim wieder heraus. Rechts der lange Slice-of-Life-Weg mit Teehaus und Sommerfest. Wohin geht die Gruppe, und wer meldet sich freiwillig als Schleim?',
    note: 'Die Mehrheit entscheidet. Die freiwillige Person bekommt im nächsten Kapitel eine besondere Rolle.'
  },
  {
    type: 'prompt',
    title: 'Das kleine Highlight',
    text: 'Was war euer schönster gemeinsamer Anime-Moment dieses Jahr? Ein lustiger Kommentar zählt genauso wie eine großartige Folge.',
    note: 'Hier gibt es keine Rangliste. Jede Erinnerung darf ihren Platz haben.'
  },
  {
    type: 'quiz',
    title: 'Die ersten Awards',
    text: 'Welcher Anime gewann bei den allerersten Crunchyroll Anime Awards 2017 den Preis „Anime of the Year“?',
    options: ['Yuri!!! on Ice', 'My Hero Academia', 'Mob Psycho 100'],
    answer: 0,
    explanation: 'Yuri!!! on Ice. Unsere eigenen Seasonal Awards sind deutlich jünger – aber ähnlich umkämpft.'
  },
  {
    type: 'prompt',
    title: 'Kapitel 8 · Der Weg nach Hause',
    text: 'Das Portal nach Hause öffnet sich nur, wenn jede Person etwas zurücklässt und etwas mitnimmt. Was bleibt in der Anime-Welt, und was kommt mit in euren Alltag?',
    note: 'Gern etwas aus den vorigen Kapiteln: der Schleim, das Lager, die Gildenklasse.'
  },
  {
    type: 'prompt',
    title: 'Ein freundlicher Gruppen-Award',
    text: 'Wofür möchtest du heute jemandem aus der Runde danken? Gute Empfehlungen, Snacks, Organisation oder einfach fürs Dabeisein?',
    note: 'Nur liebevolle Auszeichnungen. Keine Verlierer und kein Abstimmungsstress.'
  },
  {
    type: 'challenge',
    title: 'Kapitel 9 · Die letzte Szene',
    text: 'Schreibt gemeinsam die letzte Szene eurer Nebenquest: Jede Person ergänzt genau einen Satz, der an den vorherigen anschließt.',
    note: 'Die Sätze stehen in der Reihenfolge, in der ihr sie speichert, und aktualisieren sich von selbst. Morgen wartet das letzte Türchen.',
    chain: true
  },
  {
    type: 'prompt',
    title: 'Das beste Ensemble seid ihr',
    text: '24 Türchen später: Wünscht euch jeweils einen Anime für einen zukünftigen gemeinsamen Abend – und einen kleinen Wunsch für eure Runde.',
    note: 'Frohe Weihnachten! Ob ihr heute schaut oder anders feiert: Schön, dass es eure Runde gibt. Marvin und Ryo teilen einen Plan, aber natürlich nicht ihren Wunsch.'
  }
];
