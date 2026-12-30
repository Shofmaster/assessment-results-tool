/** "N-650TT", "n650tt" and "N650TT " are one tail number. */
export const plainTail = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, "");

export const sameTail = (a: string, b: string) => plainTail(a) !== "" && plainTail(a) === plainTail(b);
