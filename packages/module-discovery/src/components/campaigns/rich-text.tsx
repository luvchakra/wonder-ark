"use client";

import { useRef, useState } from "react";
import { Bold, List } from "lucide-react";
import { Button } from "@cofounderai/core/ui/button";
import { editorHtml, editorText } from "../../lib/campaigns/rich-text";

type Point = { chars: number; atStart: boolean };

/** Where the selection is, counted in characters of the text, or null on an empty line. */
function cursorIn(editor: HTMLElement): [Point, Point] | null {
  const selection = document.getSelection();
  const point = (node: Node | null, offset: number): Point | null => {
    if (node?.nodeType !== Node.TEXT_NODE || !editor.contains(node)) return null;
    const range = document.createRange();
    range.setStart(editor, 0);
    range.setEnd(node, offset);
    return { chars: range.toString().length, atStart: offset === 0 };
  };
  const from = selection && point(selection.anchorNode, selection.anchorOffset);
  const to = selection && point(selection.focusNode, selection.focusOffset);
  return from && to ? [from, to] : null;
}

/** Chrome redraws a line that becomes a bullet and moves the cursor to its start. The
 * characters are the same, so the cursor goes back to where it was among them. */
function placeCursor(editor: HTMLElement, [from, to]: [Point, Point]) {
  const find = ({ chars, atStart }: Point): [Node, number] | null => {
    const texts = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let left = chars;
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      const length = node.textContent?.length ?? 0;
      if (atStart ? left < length : left <= length) return [node, left];
      left -= length;
    }
    return null;
  };
  const [start, end] = [find(from), find(to)];
  if (start && end) document.getSelection()?.setBaseAndExtent(...start, ...end);
}

/**
 * DISC-CAMP-P0-03.5: an email's text, edited as it looks: bold and bullet points, with a
 * button for each (Ctrl+B works too). What is posted is the stored text (`**bold**`, "- "),
 * read back from the page through `editorText`, which keeps only those two; anything pasted
 * arrives as plain text. No editor package: these two commands are all it needs.
 */
export function RichTextField({ id, name, label, defaultValue }: { id: string; name: string; label: string; defaultValue: string }) {
  const editor = useRef<HTMLDivElement>(null);
  // Fixed at the start: React must not redraw the text under the person typing it.
  const [html] = useState(() => ({ __html: editorHtml(defaultValue) }));
  const [value, setValue] = useState(defaultValue);
  const read = () => editor.current && setValue(editorText(editor.current));
  const run = (command: string, argument?: string) => {
    editor.current?.focus();
    const at = command === "insertUnorderedList" && editor.current ? cursorIn(editor.current) : null;
    document.execCommand(command, false, argument);
    if (at && editor.current) placeCursor(editor.current, at);
    read();
  };
  return (
    <div className="overflow-hidden rounded-md border bg-background focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
      <div role="toolbar" aria-label="Formatting" className="flex gap-1 border-b p-1">
        {(
          [
            ["Bold", Bold, "bold"],
            ["Bullet points", List, "insertUnorderedList"],
          ] as const
        ).map(([title, Icon, command]) => (
          <Button
            key={command}
            type="button"
            size="sm"
            variant="ghost"
            aria-label={title}
            title={title}
            // Keeps the selection in the text when the button is pressed.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => run(command)}
          >
            <Icon className="size-4" aria-hidden="true" />
          </Button>
        ))}
      </div>
      <div
        ref={editor}
        id={id}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        contentEditable
        suppressContentEditableWarning
        dangerouslySetInnerHTML={html}
        onFocus={() => document.execCommand("defaultParagraphSeparator", false, "div")}
        onInput={read}
        onBlur={read}
        onPaste={(event) => {
          event.preventDefault();
          run("insertText", event.clipboardData.getData("text/plain"));
        }}
        onDrop={(event) => event.preventDefault()}
        className="min-h-40 px-3 py-2 text-base outline-none md:text-sm [&_li]:my-1 [&>div]:mb-3 [&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-5"
      />
      <input type="hidden" name={name} value={value} />
    </div>
  );
}
