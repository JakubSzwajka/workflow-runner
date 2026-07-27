/**
 * The visual language, now split across `ui/`.
 *
 * This file used to hold the tokens, the timeline styles and `escape()` in one
 * place. It kept growing, so it became a directory:
 *
 *   ui/escape.ts          the escaper, alone, so nothing pulls in a stylesheet
 *   ui/styles/base.ts     tokens, reset, badges          — shared
 *   ui/styles/timeline.ts the run and its steps          — shared
 *   ui/styles/shell.ts    rail, main pane, breakpoint    — server only
 *   ui/styles/drawer.ts   drawer, markdown, raw output   — server only
 *
 * What stays here is the seam: `report.ts` renders a run without knowing there
 * is a server, and imports the two layers a standalone page needs through this
 * module. The five rules the palette follows are documented in `styles/base.ts`.
 */
export { escape } from "./ui/escape.ts";
export { TOKENS } from "./ui/styles/base.ts";
export { RUN_STYLES } from "./ui/styles/timeline.ts";
