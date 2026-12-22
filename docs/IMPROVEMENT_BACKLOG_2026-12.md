# Anime Schedule – Übergabe der Verbesserungen (20.12.2026)

Diese Liste hält die Entscheidungen zum A–H-Backlog vom Dezember fest. Sie ergänzt `FEATURE_BACKLOG.md` (ältere Aufgaben), ersetzt es nicht. Vor der Umsetzung immer den aktuellen Main und offene PRs prüfen; „offen“ bedeutet noch nicht als vollständig erledigt verifiziert, nicht zwingend komplett fehlend.

## Bereits umgesetzt / gemergt

| ID | Änderung | PR |
| --- | --- | --- |
| A2, A4, A5, A6 | Karten ausgerichtet, Pausen einklappbar, ursprüngliche/verschobene Zeiten unterscheidbar, parallele Slots verbunden | #618 |
| A3 | Optionaler Schalter zum Dimmen gesehener Folgen | #617 |
| A8 | Kartendichte je Ansicht | #619 |
| B2 | Drag-Vorschau mit tatsächlichen Zeiten, Pausen und Verzögerungen | #626 |
| B3 | Freie Zeitslots als Drop-Ziele | #620 |
| B4 | Drag-Tausch | #622 |
| B5 | Mehrstufiges Undo | #621 |
| B6 | Abwesenheitskonflikte vor dem Speichern anzeigen | #625 |
| C2 | Spontan da per Klick bestätigen | #627 |
| C4 | Wiederkehrende Ausnahmen im Kalender | #624 |
| D1 | Catch-up nach nächstem Gruppentermin priorisieren | #623 |
| D3 | Mehrere Catch-up-Folgen gemeinsam abhaken | #627 |
| D5 | Wiederherstellung bei teilweise fehlgeschlagenem AniList/MAL-Abgleich | #629 |
| D6 | Verdächtige Folgenanzahl-Unterschiede | #628 |

## Freigegeben, noch zu vervollständigen

- [x] **A7** Gemeinsame visuelle Standards für Menüs, Dialoge, Ladezustände und Buttons; bestehende Design-Prinzipien beibehalten. Großteils schon erledigt (#592, #596, #600, #602): nur noch Lücken prüfen, keine neue Runde. Geprüft 21.12.: Ladeplatzhalter, Dialoge und Buttons folgen den Regeln; eigene Dialoge nur bei Advent (verspielt), Wrapped und lokalem Export, bewusst so gelassen.
- [x] **B1** Mehrere aufeinanderfolgende komplette Slots gemeinsam auswählen und verschieben, relative Abstände erhalten. Ein paralleler Slot zählt als eine Einheit. (gab es schon: „Mehrere Slots“ im Bearbeiten, #640; seit dem neuen Bearbeiten am 22.12. über die Auswahl-Kreise)
- [x] **B10** Kompakter Änderungsverlauf pro Tag mit Autor und Zeit. Bestehende Historie und #607 (gemergt, Person im Commit) nutzen; keine doppelte Historie. (Tagesmenü „Änderungen an diesem Tag“)
- [x] **C1** Bestehende Abwesenheitsvorschau ausbauen: konkrete ausfallende Folgen und den resultierenden Abend vor dem Speichern zeigen, inklusive „Zeiten beibehalten“.
- [x] **C6** Watch-Planer: Gründe für ungeeignete Alternativen verständlich erklären (Release, Teilnehmerkonflikte, Überschneidungen, Verschiebelimit). #633/#634 sind die Basis. (#644)
- [x] **C8** Vorgeschlagene Pläne nach Konflikten je Person vergleichen. #633 deckt die Suche nach konfliktfreien Alternativen teilweise ab; eine explizite Gegenüberstellung prüfen. (#644)
- [x] **E3** Fortsetzungen zuverlässiger erkennen und zeigen, welche vorherigen Staffeln benötigt werden. News aus #615/#616 als Hinweise von offiziellen Bestätigungen trennen.
- [x] **E4** Bestehenden Watch-Planer verbessern: aus bestätigten Season-Preview-Votes einen überprüfbaren Guckplan-Vorschlag erzeugen. Votes ändern sich auch später, besonders während des Trailerwatchs. Vor Übernahme Vorschau, keine stillen Überschreibungen; Regeln aus #632–634 beachten.
- [x] **E5** Private Awards-Stimmzettel-Vorschau mit noch unvollständigen Kategorien.
- [x] **E7** Bestehende Tier-Liste-Vergleichsansicht als Discord-taugliches Bild exportieren (keine zusätzliche Vergleichsansicht ohne Freigabe E6). Gab es schon: „Für Discord kopieren“ als Bild; Vergleich bleibt E6.
- [x] **F1** Zeitmaschine im Museum um wählbares historisches Datum erweitern. (Datumsfeld; alte Pläne mit Start „4.10“ werden jetzt gelesen)
- [x] **F2** Historisch gemeinsam ausgewählte Anime zweier Mitglieder anzeigen. („gemeinsam mit“ im Museum)
- [x] **F3** Chronologische Sammlung der historischen Awards-Sieger; vorhandene Ruhmeshalle/Museum nutzen. (Ruhmeshalle chronologisch, Jahres-Awards bei ihrem Jahr)
- [x] **G2** Identische Berechnung für `/heute`, `/woche`, Wochentagsbefehle und Bot-Status; bestehende gemeinsame Logik nutzen. (#641)
- [x] **G7** Wiederkehrende Abwesenheiten in Discord anlegen und verwalten. (Bot v8.17)
- [x] **G8** Editor-only `/verschieben` mit Vorschau und expliziter Bestätigung. (Bot v8.17)
- [x] **G9** Privater Befehl `/planänderungen` mit aktueller Historie. (Bot v8.17)
- [x] **G11** `/hilfe` nach Kategorien strukturieren und Nutzungsbeispiele ergänzen. (Bot v8.17)
- [x] **G12** Diagnosebefehl zum Abgleich des heutigen Website- und Discord-Plans. (#641)
- [x] **G13** `/settings check` um Integrationsdiagnosen und verständliche Reparaturhinweise ergänzen. (Bot v8.17)
- [x] **G14** Nach automatischem Bot-Update tatsächliche Antwortfähigkeit prüfen, nicht bloß Prozessstatus. (Bot v8.17)
- [x] **H1** Website, Bot und Discord-Zeitplan nach Timing-Änderungen automatisiert abgleichen. (#641)
- [x] **H2** Veraltete/gecachte Daten klar von aktuellen Daten unterscheiden. (#641)
- [x] **H3** Alte Website-Version automatisch aktualisieren, sofern keine ungespeicherten Änderungen verloren gehen. (#641)
- [x] **H4** Admin-Übersicht in Wartung über Deployment- und Synchronisierungsprobleme. (#641)
- [x] **H5** Wiederherstellung nach Teilspeicherung und Konflikte bei gleichzeitigen Editor-Änderungen. (#641)
- [x] **H6** Regressionstests für Parallel-Slots, Skips, Mitternacht und Abwesenheiten weiter ausbauen. (#641)

## Entscheidungen für spätere Arbeit

**Vielleicht (erst nach Freigabe):** E6 Tier-Listen zweier Mitglieder nebeneinander. C5 alternative Abende: am 21.12. freigegeben und umgesetzt, als Schalter „Andere Abende vorschlagen“ in der Abwesend-Vorschau (standardmäßig aus, bei Finale an).

**Nicht umsetzen:** A1 (nicht nötig), B7–B9, C3, C7, D2, D4, D7, D8, E1, E2, E8, F4–F7, G1, G3–G6, G10, F8 (Pinnwand-Notizen bearbeiten, von Ryo schon am 17.12. abgelehnt).

## Weitere festgelegte Anforderungen und erledigte Korrekturen

- #613: „Zeiten beibehalten“ jederzeit im Edit-Modus umschaltbar, gilt für Skip und Drag. Standard: bei nur einem verbleibenden Zuschauer wird die Show pausiert und die Folge-Slots rücken auf; mit Schalter bleibt die ursprüngliche Zeit frei. Pausen unten mit ursprünglicher Zeit; parallele Gruppen zusammen verschiebbar. #606 (gemergt) beachten: Parallel-Show zieht mit, Nachfrage vor Immer-Änderungen.
- #614: Bewertungs-Speicherindikator, kein dauerhaft angezeigter Score neben dem Button.
- #615–616: Finale sowie Fortsetzungsberichte, kostenlose öffentliche Quellen Manga Mogura (Bluesky) und IntoxiAnime (RSS). Gerücht / offizielles Announcement unterscheiden.
- #630: Season-Preview-Abstimmungen für Quecks repariert.
- #631: YouTube-Caption-API-Erkennung; OCR zunächst nur vorbereitet, keine automatisierte Frame-Analyse. Eingebrannte Untertitel nicht als bestätigt ausgeben, wenn lediglich API-Hinweise vorliegen.
- #632–634: Hauptslot nach Zuschaueranzahl (bei Gleichstand mehr Ja-Stimmen); Solo-Shows im Gruppenplan ausblenden; bestätigte Einzelfolgen nur in tatsächlicher Release-Woche; konfliktfreie Lösungen bevorzugen, Konflikte ehrlich anzeigen; maximaler Release-Verzug konfigurierbar, Standard drei Tage.
- #636–637: Regionale Folgenverzögerungen persistent berücksichtigen (Lulutto Lilly, Welsh & Shedar), Finale nach lokaler Veröffentlichung statt Japan.
- Winter-Guckplan: Live-Sheet am 20.12. verifiziert. `Guckplan Winter 2027` GID 1573034330, zugehöriger Katalog GID 966052173. Wechsel am 01.01.2027, 00:00 Berlin. Herbst davor aktiv. Aktuelle Veröffentlichungen und Caches prüfen; keine manuellen Änderungen am Live-Sheet für diesen Wechsel.

## Empfohlene Reihenfolge (Vorschlag, keine neue Freigabe)

1. Zuverlässigkeit H1–H6 und Plan B1/B10/C1/C6/C8 gemeinsam mit zugehörigen Tests.
2. Season Preview, Awards und Museum (E3/E4/E5/E7/F1–F3).
3. Bot G2/G7–G9/G11–G14, mit gemeinsamem Scheduling und Diagnose.
4. Übergreifende UI-Konsistenz A7. Bestehende Funktionen verbessern statt eine neue Oberfläche einzuführen.

Für alle Änderungen: AGENTS.md und CLAUDE.md beachten; zusammengehörige Änderungen bündeln, lokal testen, PR erst nach grünen Checks mergen. Neue rein informative Bot-Befehle standardmäßig privat. Keine zusätzlichen Inhalte in automatischen täglichen Discord-Posts. Status hier erst nach überprüftem Merge aktualisieren.
