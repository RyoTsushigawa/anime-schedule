// Everything the site can do, for the list behind "N Funktionen" in the "Mehr" menu (the number is counted
// from this list). One entry = something a person can see or use on its own; options of one setting count
// once, bug fixes and background jobs don't. Add a line here with every new feature.
const SITE_FEATURES = [
  ['Wochenplan', [
    'Folgen, die alle schon gesehen haben, werden vor ihrem Slot automatisch übersprungen',
    'Guckplan live aus dem Google Sheet der Gruppe', 'Sendezeiten von AniList', 'Release-Zeit, Guck-Zeit oder beide',
    'Deutsche Stream-Links pro Serie', 'Alternative Quellen (AniWorld, SubsPlease, Nyaa, 0neko)', 'Bevorzugter Dienst und Prime-Link-Auswahl',
    'Wochen blättern und „Heute“', 'Angezeigte Tage wählen', 'Eigene Ansicht („Für“: nur die Serien einer Person)',
    'Wer schaut mit (Zuschauer)', 'Offene Folgen', 'Gesehene ausblenden (eigene Ansicht)', 'Letzte Suchen direkt in der Suchleiste löschen', 'Leere Tage ausblenden', 'Leere Tage sagen warum: nichts geplant, nur für andere (mit „Gruppe ansehen“) oder alles gesehen', 'Abgehakte Folge bleibt kurz mit „✓ Gespeichert“ stehen', '↩ direkt neben einem frischen Haken (10 Sekunden)', 'Haken ohne Verbindung werden gemerkt und automatisch nachgetragen', 'Allein-Serien werden nach dem Abhaken abgedunkelt', 'Stream-Links eines Tages kopieren', 'Folge abhaken (AniList)', 'MyAnimeList-Verbindung', 'Auto-Abhaken beim Öffnen',
    'Drop-Button (auf Wunsch immer sichtbar)', 'Bewerten', 'Hinweise zu Pausen und unbestätigten Zeiten', 'Ersatz bei AniList-Ausfall (letzte gespeicherte Woche)',
    'Als App auf dem Startbildschirm, mit Offline-Kopie und „Neu laden“ bei Updates', 'Nachschlagen (auch mit Spitznamen), letzte Suchen löschbar',
    'Wochenübersicht pro Person', 'Startet bald (Premieren der nächsten Season, mit Cover)', 'Season-Ende: in den letzten zwei Wochen eine Zeile mit Awards, Wrapped und Troddl', 'Finale- und „Fortsetzung angekündigt“-Hinweise',
    'Lange und doppelte Folgen', 'Doppelfolgen und lange Folgen automatisch erkannt (zwei Slots)', 'Beendete Serien verschwinden still aus dem Plan', 'Pausen und Recaps im Plan', 'Der Abend auf einen Blick (von–bis, Anzahl Folgen)', '„Erst ab …“, wenn eine Folge nach unserer Guckzeit erscheint', 'Plan-Check', 'Planänderungen', 'Seriendaten prüfen',
    'Folgennummern vergleichen', 'Falschen Link melden', 'Discord-Nachricht für jeden Tag (Formate, Kopieren)',
    'Spitznamen und Emotes', 'Täglicher Discord-Post um 9 Uhr, bei Änderungen aktualisiert und angepinnt', 'Im Discord-Post: offene Season-Preview-Stimmen',
    'Warnung im Bot-Kanal, wenn der Tagespost fehlschlägt',
  ]],
  ['Plan bearbeiten', [
    '„Speichert… / Gespeichert“ mit „Nochmal versuchen“', 'Konflikte beim gleichzeitigen Bearbeiten werden erklärt', 'Mehrere Folgen skippen mit Zeitvorschau und Rückgängig',
    'Bearbeitungszugang (GitHub-Schlüssel)', 'Serien verschieben (einmalig, bis zu einer Woche oder dauerhaft), auch per Ziehen, mit Vorschau, wo die Serie landet', 'Zwei Serien direkt tauschen (diese Woche, bis … oder dauerhaft), mit einem Rückgängig für beide', 'Warnungen beim Verschieben: Überschneidung, vor der Ausstrahlung', 'Tag bearbeiten',
    'Serie überspringen, mit „Zeiten beibehalten“', 'Verspätungen für alle, mit Gründe-Liste', 'Nachholen: Folgen in den Plan legen',
    'Automatisch einplanen', 'Zeit pro Abend beim Nachholen', 'Pause überspringen, spätere Serien rücken auf', 'Link-Meldungen prüfen und korrigieren', 'Bearbeiter-Zugang für vertraute Leute (ohne den GitHub-Schlüssel)', 'Discord-Zustellung',
  ]],
  ['Abwesenheiten', [
    'Abwesenheits-Kalender (Tage, Zeiträume, ab/bis Uhrzeit)', 'Abwesend oder anwesend nur bei einzelnen Folgen („Nur Folgen“)', 'Schichtplan aus Discord: späte Tage automatisch eingetragen und als „Schicht“ markiert', 'Optionaler Grund für eine Abwesenheit', 'Wiederkehrende Abwesenheiten', 'Wochenübersicht der Abwesenheiten',
    'Nach Person filtern', 'Wirkung auf den Plan (überspringen, aufrücken, Namen durchgestrichen)', 'Warum jemand fehlt', 'Vor dem Speichern: welche Serien dadurch ausfallen', 'Überlappende Wiederholungen markiert', 'Gelöschte Abwesenheit rückgängig machen',
  ]],
  ['Catch-up & Other', [
    'Catch-up-Ansicht', 'Zeitplan und Catch-up merken sich beim Wechseln, wo du warst', '„Stand“ neben dem Aktualisieren-Knopf', 'Catch-up sortieren', 'Anpinnen', '„Später“ für einzelne Serien, einzeln zurückholen', 'Mehrere auf einmal ändern und Folgen-Stepper', 'Ältere Serien (eigenes Tempo)',
    'Allein schauen', 'Lokale Liste mit Backup (Export und Import)',
  ]],
  ['Einstellungen & Werkzeuge', [
    'Wartung: alle Prüfungen an einem Ort', 'Person schnell wechseln (Person in der Leiste)',
    'Hell / dunkel', 'Akzentfarben, auch die eigene Guckplan-Farbe', 'Dichte (bequem, kompakt, nur Text)', 'Schriftgröße', 'Hoher Kontrast',
    'Einstellungen exportieren und importieren', 'Anzeige mit einem Klick zurücksetzen', 'Wartung › Zustand (Datenstand, Hintergrund-Jobs, Helfer)', 'Sync-Verlauf', 'Listen-Check (auch Fremdeinträge aus dem Guckplan entfernen)', 'Kontoverbindung prüfen',
    'AniList ↔ MAL vergleichen', 'Ausgewählte Einträge von AniList auf MyAnimeList übernehmen', 'Hilfe mit Themen und Tastenkürzeln, immer erreichbar über das ? neben dem Namen', 'Willkommen beim ersten Besuch: drei kurze Schritte', 'Patch-Notes mit „Letztes neues Feature“', 'Feedback-Link',
  ]],
  ['Season Preview', [
    'Kurz vor Season-Start direkt im Plan verlinkt',
    'Saison-Start-Check: Serien mit genug „Ja“, die im Guckplan noch keinen Tag und keine Uhrzeit haben',
    'Trailer zu jeder Serie', 'Gemeinsam abstimmen (Ja / Vielleicht / Nein)', 'Stimmen mit Namen', 'Filter, die gemerkt werden',
    'Start-Leiste nach Startwoche', 'Cover (einmal pro Woche von AniList, MyAnimeList oder LiveChart)', 'Entwürfe, wenn eine Stimme nicht ankam', '„Nächste offene Serie“',
    'Vorschläge für Fortsetzungen', 'Gruppencode', 'Automatische YouTube-Trailer-Playlist', 'Gesamtlänge der Trailer an der Playlist', 'Eigene alternative Videos',
  ]],
  ['Watch Planner', [
    'Abendplan aus den Stimmen', 'Ziehen oder Tippen zum Umstellen', 'Gespeicherte Varianten', 'Als Link teilen', 'Testmodus', 'Startwochen',
    'Abwesenheiten der geplanten Woche automatisch berücksichtigen',
  ]],
  ['Anime Wrapped', ['Season-Wrapped', 'Jahres-Wrapped', 'Ganze Gruppe', '„Wer ist wer?“', 'Karte als Bild speichern', 'Essen zur Season', 'Börse und Awards im Rückblick']],
  ['Tier-Liste & Awards', ['Tier-Liste mit „Für Discord kopieren“', 'Awards mit 22 Kategorien wie bei den Crunchyroll Awards', 'Eurovision-Punkte: 12, 10 und 8 pro Kategorie',
    'Nominierte durchsuchen (auch Figuren von AniList)', 'Ceddl of the Year: Kandidaten über die Season sammeln', 'Geheime Gruppenabstimmung mit „Auflösen“',
    'Abstimmungsschluss zum Start der nächsten Season', 'Kategorien bewusst auslassen', 'Bestes Opening / Ending: die Songs der Season zur Wahl (AnimeThemes)', 'Openings und Endings vorher anhören, als Playlist',
    'Punktevergabe-Show: Wertung für Wertung, „… und unsere 12 Punkte gehen an …“', 'Ruhmeshalle']],
  ['Anime-Börse', ['Taler verdienen mit Cover-Rätsel, Anime-Quiz, Daily Wordle (Schwer und Extrem) und Season-Preview-Stimmen', 'Nachfrage: eure Käufe und Verkäufe bewegen den Schlusskurs (höchstens ±5 % am Tag)', 'Aktien auf die Season-Anime mit Spielgeld, die ganze Season täglich von 8 bis 24 Uhr handelbar', 'Tägliche Kurse aus AniList und euren eigenen Bewertungen', 'Drops lassen den Kurs fallen, je früher desto stärker',
    'Kurs-Graphen pro Serie und für dein Depot', 'Wall-Street-Regeln: Ordergebühr, T+1, Leerverkäufe, Circuit Breaker', 'Rangliste nach Depotwert', 'Dividenden jeden Sonntag (nach eurer Bewertung)', 'Awards-Bonus für richtige 12-Punkte-Tipps', 'Limit-Orders (kaufen oder verkaufen, sobald ein Schlusskurs dein Limit erreicht)', 'Nur für dich: Bestätigung über AniList oder PIN (auch bei den Awards)']],
  ['Profile', ['Profilkarte pro Person: Tarotkarte, Stat-Rad, Covers, Stempel und Season-Geschichte', 'Eigener Titel, Satz, Favorit und Farbe; Titel schalten sich mit Seasons, Börse und Awards frei', 'Taler-Shop: Rahmen, eigener Titel und Name im Farbverlauf (eigenes Guthaben, getrennt von der Börse)', 'Namen im Plan führen zum Profil']],
  ['Troddl', ['Reviews mit Wertung von 0 bis 100 (mindestens 300 Zeichen)', 'Eigener Kritiker-Name pro Person, frei wählbar', 'Troddlrating ab zwei Reviews', 'Troddlrating beim Darüberfahren über den Seriennamen', 'Archiv nach Season und Wertung', 'Schreiben in drei Schritten: zuletzt gesehene Anime antippen, Wertung mit Worten, Themen-Knöpfe', 'Serie fertig geschaut: „Auch eine Troddl-Review schreiben“ direkt aus der Bewertung', 'Troddlrating auf dem Handy: erster Tipp auf den Namen zeigt die Karte', 'Season Preview: bei Fortsetzungen das Troddlrating der Staffel davor', 'Awards: die eigene Troddl-Wertung als Hinweis in der Auswahl', 'Wrapped: bestes Troddlrating, großzügigster und strengster Kritiker, größter Streitfall', 'Börse: eure Reviews schieben den Kurs mit, ab der ersten Review (höchstens ±5 %)', '„Noch zu bewerten“: zuletzt fertig geschaute Anime ohne eigene Review', 'Reaktionen auf Reviews (👍 😂 🤔), nur als Anzahl', 'Kritiker-Profile: alle Reviews eines Kritikers, Schnitt und wie streng er wertet']],
  ['Spiele', ['Spieleseite mit dem heutigen Stand und kurzer Erklärung je Spiel', 'Titel-Rätsel (täglich / endlos, normal / schwer / extrem, Hinweise, Auflösen im Extrem-Modus)', 'Anime Cover Quiz',
    'Inhalts-Rätsel mit Archiv und Statistik', 'Anime-Quiz',
    'Jeopardy: eigene Boards bauen (Kategorien, Punkte, Bilder, Daily Double, Final Jeopardy) und als Host moderieren', 'Jeopardy: PowerPoint-Boards einlesen, Boards als Datei weitergeben']],
  ['Sonstiges', ['Gastansicht: ohne Gruppencode alles ansehen, mitmachen nur mit Code', 'Glocke mit Ankündigungen auf allen Seiten, eine neue einmal als Leiste', 'Leichter Schnee im Dezember (Plan, Hub, Adventskalender)', 'Adventskalender mit 24 Anime-Überraschungen', 'Masterset Tracker', 'McRib bestellen', 'Gegner-Scout (nur für Rei): Handball-Spielberichte von nuLiga als Text ausgewertet, mit Torschützen, Strafen und Spielverlauf']],
];
// What's coming: approved in the feature challenge (FEATURE_BACKLOG.md) but not built yet. Move a line up to
// SITE_FEATURES when it's live.
const SITE_PLANNED = [];

