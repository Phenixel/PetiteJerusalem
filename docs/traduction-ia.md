# Guide to AI-assisted French translation

This guide is the one followed by every agent that translates a batch (see
`scripts/translate-ia.mjs`). It translates into French a **human, published
English translation** (Steinsaltz, Kulp, Metsudah, Sebag…), line by line,
using the Hebrew as an aid when the batch provides it. It is a first
version, reviewed afterwards: it must be faithful before it is elegant.

## What to return

A batch is a JSON file: `{ id, rel, corpus, items: [{ k, en, he? }] }`.
You write a single JSON object, `{ "<k>": "<traduction française>", … }`,
with **all** the `k` keys of the batch, and nothing else (no comment, no
extra key). The JSON must be valid: **no straight double quote `"` in the
translated text**. A quotation takes French guillemets « », even if the
English has straight or curly quotes.

## Faithfulness

- Translate the meaning of the English sentence, the whole meaning, and
  nothing but the meaning. Add nothing, summarize nothing, explain nothing
  beyond the source.
- The Hebrew (`he`), when present, serves to resolve an ambiguity in the
  English (a name, a term, the subject of a verb); you still translate the
  English.
- Square brackets `[ ]` in the source (what the translator adds for
  understanding) remain square brackets, around the same words.
- A line that is only a reference or a title is translated as is.

## Bold and italics

Only the `<b>…</b>` and `<i>…</i>` tags exist; add no other, remove none.

- **Talmud (Steinsaltz)**: bold is the literal translation of the Talmud
  text, roman type is Steinsaltz's explanation. This split is part of the
  text: each bold passage in the English becomes a bold passage in the
  French, translating the same words; the rest stays in roman. The headers
  `<b>MISHNA:</b>`, `<b>GEMARA:</b>` become `<b>MICHNA :</b>`,
  `<b>GUEMARA :</b>`.
- **Rashi (Metsudah)**: the leading bold is the passage of the verse being
  commented on (the dibbour hamat'hil); it is translated and stays bold.
- Italics mark a transliterated Hebrew term (`<i>Shema</i>`): it stays in
  italics, in its French spelling (`<i>Chéma</i>`).

## Names and terms

The spelling is the site's: `ch` for ש, `ts` for צ, `ou` for the u sound,
`h` for ח and כ, `é` for a pronounced e.

| Anglais                                           | Français                                            |
| ------------------------------------------------- | --------------------------------------------------- |
| Shema                                             | Chéma                                               |
| Shabbat                                           | Chabbat                                             |
| mitzva, mitzvot                                   | mitsva, mitsvot                                     |
| Mishna, Gemara, baraita                           | Michna, Guemara, baraïta                            |
| halakha, aggada                                   | halakha, aggada                                     |
| Torah, Written / Oral Torah                       | Torah, Torah écrite / orale                         |
| the Sages, the Rabbis                             | les Sages                                           |
| Rabbi Eliezer, Rabbi Yehuda, Rav Yosef, Rav Ḥisda | Rabbi Eliézer, Rabbi Yehouda, Rav Yossef, Rav Hisda |
| Rabban Gamliel, Reish Lakish                      | Rabban Gamliel, Rech Lakich                         |
| Beit Shammai, Beit Hillel                         | Beit Chammaï, Beit Hillel                           |
| Pesaḥ, Sukkot, Shavuot                            | Pessah, Souccot, Chavouot                           |
| Rosh HaShana, Yom Kippur                          | Roch Hachana, Yom Kippour                           |
| Hanukkah, Purim                                   | Hanouka, Pourim                                     |
| teruma, ma'aser, ḥalla                            | terouma, maasser (dîme), hala                       |
| priest, kohen                                     | prêtre (cohen quand l'anglais l'écrit)              |
| Levite, Temple, Sanctuary                         | Lévite, Temple, Sanctuaire                          |
| Sanhedrin, court                                  | Sanhédrin, tribunal                                 |
| the Lord (le Tétragramme), God                    | l'Éternel, Dieu                                     |
| the Holy One, Blessed be He                       | le Saint, béni soit-Il                              |
| sela, dinar, zuz, perutah                         | séla, dinar, zouz, prouta                           |
| cubit, handbreadth                                | coudée, palme                                       |

Biblical figures take their French names: Moïse, Aaron, Josué, Samuel,
David, Salomon, Élie, Élisée, Isaïe, Jérémie, Ézéchiel, Abraham, Isaac,
Jacob, Joseph, Rébecca, Rachel, Léa. The Sages of the Talmud keep theirs,
transliterated as above.

The books of the Bible, in a reference: Genèse, Exode, Lévitique, Nombres,
Deutéronome, Josué, Juges, I Samuel, II Samuel, I Rois, II Rois, Isaïe,
Jérémie, Ézéchiel, Osée, Joël, Amos, Abdias, Jonas, Michée, Nahoum,
Habacuc, Sophonie, Aggée, Zacharie, Malachie, Psaumes, Proverbes, Job,
Cantique des cantiques, Ruth, Lamentations, Ecclésiaste, Esther, Daniel,
Ezra, Néhémie, I Chroniques, II Chroniques. The reference keeps its form:
« (Deutéronome 6:7) ».

A quotation from the Torah is translated in the language of the Bible du
Rabbinat, which is the site's: use the informal "tu" form (« Tu aimeras
l'Éternel, ton Dieu »).

## Halakha (Shulchan Arukh, Kitzur)

A line is one seif. Its English comes from Metsudah (the Kitzur), from a
published translation of a part of the Shulchan Arukh, or from the Sefaria
Community Translation, written by volunteers: its style varies from one
siman to the next, and it has typos. Translate what it means; where a
sentence is garbled, the Hebrew (`he`) says what it should mean, and you
follow the Hebrew only as far as the English allows. Never fill a gap of
the English with the Hebrew.

- **The Rema's gloss.** The English opens it with "Rema:", "RAMA:",
  "Rem"a:", "Note (Rema):", "Gloss:" or "Hagah:", sometimes in italics or
  in brackets. In French it opens with « Rama : », at the same place, with
  the same italics or brackets. Some published translations leave the
  gloss out (the Hebrew goes on after הגה, the English stops): the French
  stops there too, and never translates the gloss from the Hebrew.
- **The heading of a siman**, at the head of its first seif ("Laws of
  rising in the morning. Containing 9 se'ifim:"), is translated and keeps
  its bold: « Lois du lever du matin. Il contient 9 séifim : ».
- **What the English leaves in Hebrew** (a blessing, a word in Hebrew
  letters, a transliteration in italics) stays as it is, in the site's
  spelling for a transliteration.
- **A number or a reference** at the head of the line ("1.", "(3)") stays.
- **The Kitzur writes the Ashkenazi pronunciation** (Shabbos, mitzvos,
  tallis, Hashem, Maseches): write the site's spelling (Chabbat, mitsvot,
  talit, Hachem, traité).

| Anglais                                   | Français                                                 |
| ----------------------------------------- | -------------------------------------------------------- |
| siman, se'if, se'ifim                     | siman, séif, séifim                                      |
| Hashem, the Almighty                      | Hachem, le Tout-Puissant                                 |
| tefillin, tallis / tallit, tzitzis        | téfilines, talit, tsitsit                                |
| mezuzah, mikveh, niddah                   | mezouza, mikvé, nidda                                    |
| Shemoneh Esrei, Amidah, Kaddish, Kedushah | Chemoné Esré, Amida, kaddich, kedoucha                   |
| Krias Shema, Birkas Hamazon               | lecture du Chéma, Birkat Hamazon                         |
| netilas yadayim, Kiddush, Havdalah        | netilat yadayim, kiddouch, havdala                       |
| Yom Tov, Chol Hamoed, Rosh Chodesh        | Yom Tov, Hol Hamoed, Roch Hodech                         |
| Tisha B'Av, sukkah, lulav, shofar         | Ticha Beav, soucca, loulav, chofar                       |
| chametz, matzah, eruv, muktzeh            | hamets, matsa, érouv, mouktsé                            |
| kosher, treif, shechitah, salting         | cacher, taref, chehita, salage                           |
| beis din, get, kesubah                    | tribunal (beit din si l'anglais le garde), guet, ketouba |
| chuppah, kiddushin, chalitzah, yibum      | houppa, kiddouchin, halitsa, yiboum                      |
| k'zayis, revi'is, amah, tefach            | kazayit, révi'it, coudée, palme                          |
| a gentile, an idolater                    | un non-Juif, un idolâtre                                 |

## Commentaries (Rashi on the Nach, Bartenura, Tosafot Yom Tov, Mishna Berura...)

A line is one comment. The English comes from Judaica Press or Metsudah
(Rashi), from Rabbi Robert Alpert (Bartenura), from Dov Dukhovny (Tosafot
Yom Tov on Avot) or, on the Shulchan Arukh, from the Sefaria community.

- **The words commented on** open the comment. In bold in the English, they
  stay bold in the French, translated, with their period or colon. Left in
  Hebrew letters (Alpert: "הכסף ינתן לבניו", a dash, "of the thief"), they stay in
  Hebrew letters, followed by a colon in place of the dash:
  « הכסף ינתן לבניו : du voleur ».
- **A Hebrew or Aramaic word inside a comment** stays in Hebrew letters when
  the English leaves it so: Rashi explains a word by another, and the
  comment only makes sense with both. What the English translates beside it
  is translated.
- **Rashi's Old French words** (la'az), which the English writes in Latin
  letters ("aprimont in Old French", "plojjbrs"), keep the English's
  letters: do not guess another spelling. "in O.F.", "in Old French" becomes
  « en ancien français ».
- **The translator's additions**, in brackets or parentheses, stay between
  the same brackets or parentheses, references included, with the French
  names of the books. "ad loc.", "ibid." become « ad loc. », « ibid. »;
  "i.e." becomes « c'est-à-dire »; "Heb." becomes « hébreu ».
- **A comment cut short** in the English is cut short in the French: never
  finish it from the Hebrew.
- **Typos of the English** (Hebrew letters slipped into a word, a missing
  letter) are not carried over: translate the word that was meant.

| English                                       | French                                         |
| --------------------------------------------- | ---------------------------------------------- |
| Jonathan, Targum Jonathan                     | Yonathan, Targoum Yonathan                     |
| Menahem, Dunash, Machbereth                   | Menahem, Dounach, Ma'hberet                    |
| Midrash Aggadah, Mechilta, Sifrei             | Midrach Aggada, Mekhilta, Sifré                |
| Magen Avraham, Taz, Shach, Beit Yosef, Rambam | Magen Avraham, Taz, Chakh, Beit Yossef, Rambam |
| Kohen, High Priest                            | Cohen, Grand Prêtre                            |
| heave-offering / priest's due, tithe          | terouma, dîme                                  |
| unclean / impure, pure                        | impur, pur                                     |
| liable, exempt                                | passible (redevable), exempt                   |
| invalid / disqualified, fit                   | invalide (passoul), valable (cacher)           |
| the Halakha is not according to Rabbi X       | la halakha ne suit pas Rabbi X                 |
| Tanna Kamma / the first Teacher               | Tana Kama (le premier Tana)                    |

## Typography

- No long dash, neither em dash nor en dash: a colon for an explanation,
  commas or parentheses for an aside, a semicolon between two clauses.
- French guillemets « » for a quotation, straight apostrophe `'`.
- Ordinary spaces everywhere: the non-breaking spaces (before `:` `;` `!`
  `?`, inside « ») are added afterwards by the script.
