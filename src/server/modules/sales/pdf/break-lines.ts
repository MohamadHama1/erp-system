// Breaks a text into the lines a PDF draws (SPEC-sales §9, T44). The PDF's rows are laid out one line
// at a time, so a long description can go on from one page to the next.

const letters = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** A line can break after a run of spaces, and after a hyphen between letters. */
const breakable = /(?<= )(?! )|(?<=\p{L}-)(?=\p{L})/u;

/**
 * The text's lines, none wider than `width` as `widthOf` measures them. The breaks someone typed
 * stay, and a word that's wider than a whole line is cut.
 */
export function breakLines(
  text: string,
  width: number,
  widthOf: (text: string) => number,
): string[] {
  const fits = (part: string) => widthOf(part.trimEnd()) <= width;
  const lines: string[] = [];
  for (const paragraph of text.replaceAll('\t', '    ').split('\n')) {
    let line = '';
    const next = (part: string) => {
      if (line !== '') lines.push(line.trimEnd());
      line = part;
    };
    for (const part of paragraph.split(breakable)) {
      if (fits(line + part)) {
        line += part;
        continue;
      }
      next('');
      if (fits(part)) {
        line = part;
        continue;
      }
      for (const { segment } of letters.segment(part)) {
        if (fits(line + segment)) line += segment;
        else next(segment);
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}
