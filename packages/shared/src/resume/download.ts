// What a downloaded resume is called: "First_Last_Resume.pdf" from the name on the resume, as Enhancv names its
// downloads, or "Resume.pdf" with no name. The Download dialog offers the stem for the person to change, and what they
// type is cleaned the same way, so every file name is safe on Windows, macOS and Linux.
// v394 PDFTITLE (the owner, 2026-12-02): a cover letter is named the same way ("First_Last_Cover_Letter.pdf", never
// "<Company> - <Job title>"), and the title inside a printed PDF or Word file is its file name's stem: what a recruiter's
// viewer or an ATS shows (downloadStemOf).

export const RESUME_DOWNLOAD_EXTENSIONS = ['pdf', 'docx', 'txt'] as const;
export type ResumeDownloadExtension = (typeof RESUME_DOWNLOAD_EXTENSIONS)[number];

/** The longest stem kept, in characters. */
export const MAX_DOWNLOAD_STEM_LENGTH = 100;
const FALLBACK_STEM = 'Resume';
/** v394 PDFTITLE: what a cover letter's stem ends with, and is alone with no name. */
const LETTER_STEM = 'Cover_Letter';

// Characters no file system takes (or takes badly), control characters and invisible format characters.
const UNSAFE = /[\\/:*?"<>|\p{Cc}\p{Cf}]/gu;
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)$/i;

/** A typed file-name stem made safe: unsafe characters out, spaces as they are, no leading or trailing dots. */
export function cleanDownloadStem(value: string): string {
  const stem = value
    .normalize('NFC')
    .replace(UNSAFE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');
  const cut = Array.from(stem).slice(0, MAX_DOWNLOAD_STEM_LENGTH).join('').replace(/[.\s]+$/, '');
  return RESERVED.test(cut) ? `${cut}_` : cut;
}

/** "Maren_Kowalczyk-Hart_<ending>": the name's words joined by underscores; the ending alone with no name. */
function nameStem(name: unknown, ending: string): string {
  const words = cleanDownloadStem(typeof name === 'string' ? name : '')
    .split(' ')
    .filter(Boolean);
  if (words.length === 0) return ending;
  return cleanDownloadStem(`${words.join('_')}_${ending}`);
}

/** "Maren_Kowalczyk-Hart_Resume": the name's words joined by underscores; "Resume" with no name. */
export function defaultResumeDownloadStem(name: unknown): string {
  return nameStem(name, FALLBACK_STEM);
}

/** v394 PDFTITLE: "Maren_Kowalczyk-Hart_Cover_Letter"; "Cover_Letter" with no name. */
export function defaultLetterDownloadStem(name: unknown): string {
  return nameStem(name, LETTER_STEM);
}

/** v394 PDFTITLE: the file name of a downloaded cover letter, from the name on the resume it is written with. */
export function letterDownloadFileName(name: unknown, extension: Exclude<ResumeDownloadExtension, 'txt'>): string {
  return `${defaultLetterDownloadStem(name)}.${extension}`;
}

/** v394 PDFTITLE: a file name without its extension: the title printed inside the file ("A_B_Resume.pdf": "A_B_Resume"). */
export function downloadStemOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}

/** The file name of a download: the stem the person chose (cleaned), else the default from the name on the resume. */
export function resumeDownloadFileName(
  document: { name?: unknown } | null | undefined,
  extension: ResumeDownloadExtension,
  stem?: string,
): string {
  const chosen = stem === undefined ? '' : cleanDownloadStem(stem);
  return `${chosen || defaultResumeDownloadStem(document?.name)}.${extension}`;
}
