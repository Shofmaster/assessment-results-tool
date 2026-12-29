/** What the camera read off one frame: as printed, never inferred. */
export interface ScreenReading {
  /** False when the frame holds nothing useful (blur, hangar floor, a thumb). */
  useful: boolean;
  tailNumber: string;
  /** Aircraft serial only. A component's serial goes in `componentSerial`. */
  aircraftSerial: string;
  componentSerial: string;
  partNumbers: string[];
  ataChapters: string[];
  faultCodes: string[];
  /** The squawk or fault text as written. */
  problem: string;
  /** One or two plain-English sentences saying what is in view. */
  plainEnglish: string;
  suggestedQuestions: string[];
}

/** Facts gathered over several frames of the same job. */
export type JobFacts = Pick<
  ScreenReading,
  | 'problem'
  | 'componentSerial'
  | 'partNumbers'
  | 'ataChapters'
  | 'faultCodes'
  | 'plainEnglish'
  | 'suggestedQuestions'
>;

export interface ScanAircraft {
  _id: string;
  tailNumber: string;
  aircraftTypeId?: string;
  make?: string;
  model?: string;
  serial?: string;
}

export interface ScanPublication {
  documentId: string;
  title: string;
  publicationType?: string;
  makeModel?: string;
  partNumber?: string;
  revisionNumber?: string;
  revisionDate?: string;
  aircraftIds?: string[];
  aircraftTypeIds?: string[];
}
