import type { Ref } from "vue";
import type { TextStudyJsonEntry } from "../../models/models";
import type { TextContent, TextSection } from "../../services/textService";

/**
 * The text open in the reader, as the page hands it to its parts
 * (useTextTranslation, useReaderNavigation, useReadingResume...). The page
 * alone writes it, from the address and from the file it loads.
 */
export interface OpenText {
  /** Its id in the catalog, a number in a string; "" for an address that names none. */
  textId: Readonly<Ref<string>>;
  entry: Readonly<Ref<TextStudyJsonEntry | null>>;
  /** Null as long as the file is on its way, and when it did not come. */
  content: Readonly<Ref<TextContent | null>>;
  /**
   * Is `content` the one of `textId`? Going from a text to another on the same
   * page, the address changes before the new content arrives.
   */
  isLoaded: () => boolean;
  /** The chapter the address names; undefined on the list of the chapters. */
  sectionParam: Readonly<Ref<number | undefined>>;
  /** The chapter on the screen; null on the list, and while the text loads. */
  section: Readonly<Ref<TextSection | null>>;
  /** The section written in a position or a bookmark: null for a text in one piece. */
  positionSection: Readonly<Ref<number | null>>;
  isSingleSection: Readonly<Ref<boolean>>;
  showSectionList: Readonly<Ref<boolean>>;
  /** A tefila, a brakha, a text of a feast: prayed, not studied. */
  isLiturgy: Readonly<Ref<boolean>>;
}
