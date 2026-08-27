import { InjectionToken } from '@angular/core';

/**
 * One toolbar control.
 *
 * The set is deliberately closed. Everything here maps to a command whose
 * output stays inside the sanitizer's allowlist — adding a colour or font-size
 * button would produce markup the sanitizer then strips, which looks like the
 * editor is broken.
 */
export type EditorTool =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strike'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'paragraph'
  | 'ul'
  | 'ol'
  | 'quote'
  | 'link'
  | 'unlink'
  | 'undo'
  | 'redo'
  | 'clear'
  | 'source';

/** Toolbar groups. Each inner array is rendered together, separated by a rule. */
export type EditorToolbar = readonly (readonly EditorTool[])[];

/**
 * The default toolbar — the same commands the legacy quill instance offered,
 * minus the ones whose output the sanitizer would drop.
 */
export const DEFAULT_EDITOR_TOOLBAR: EditorToolbar = [
  ['bold', 'italic', 'underline'],
  ['h1', 'h2', 'paragraph'],
  ['ul', 'ol'],
  ['link', 'unlink'],
  ['undo', 'redo'],
  ['clear', 'source'],
];

export interface EditorConfig {
  toolbar?: EditorToolbar;
  classes?: string;
  /** Minimum height of the writing surface. Any CSS length. */
  min_height?: string;
}

export const EDITOR_CONFIG = new InjectionToken<EditorConfig>('EDITOR_CONFIG');
