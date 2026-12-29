/**
 * Loads the locally-stored texts under `public/texts/`.
 *
 * Files come from the public Sefaria dataset and are served as static assets, with no
 * external network call. This service turns a study text ({@link TextStudyJsonEntry})
 * into ready-to-read sections. Its parts are in `text/`; what imports it from here goes on
 * doing so.
 */
export {
  rubricText,
  type DafBlock,
  type SectionHeading,
  type Rubric,
  type Halakha,
  type TextRun,
  type KlafKind,
  type TextParagraph,
  type TextChoice,
  type TextLink,
  type TextDay,
  type TextBlock,
  type TextSection,
  type TextContent,
} from "./text/model";
export { saidOn, calendarDay, occasionsForDay } from "./text/occasions";
export { cleanText, alignTranslation, richRuns, type RichRun } from "./text/lines";
export {
  numbersVerses,
  linesByDaf,
  verseNumber,
  torahVerseRefs,
  placeLabel,
  type VerseRef,
} from "./text/verses";
export { tractateSlug, tractateFromLink, resolveFilePath } from "./text/paths";
export { parseTefilaBlocks } from "./text/tefila";
export { MissingTextFileError, parseContent, loadText } from "./text/load";
export {
  isAiTranslation,
  translationLangsOfPath,
  translationPath,
  translationLangs,
  loadTranslation,
  type TranslationSource,
  type TextTranslation,
} from "./text/translations";
export {
  parseRashiComment,
  parseParashaRashi,
  parseCommentaryGroups,
  loadParashaRashi,
  loadTanakhRashi,
  parseMishnaMeforshim,
  loadMishnaMeforshim,
  HALAKHA_MEFORSHIM_CHUNK,
  parseHalakhaMeforshim,
  loadHalakhaMeforshim,
  flatMeforshim,
  MEFORSHIM_CHUNK,
  parseDafMeforshim,
  loadDafMeforshim,
  type CommentaryLangPicker,
  type RashiComment,
  type MishnaMeforshim,
  type HalakhaMeforshim,
  type DafMeforshim,
} from "./text/commentaries";
