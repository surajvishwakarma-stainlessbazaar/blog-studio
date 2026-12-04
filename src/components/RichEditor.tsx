import { useEffect, useRef } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import { api } from "../lib/api";
import { IMAGE_TYPES, LIMITS } from "../lib/constants";

// Only the tags the API keeps: h2, h3, p, strong, em, lists, links, images, tables, blockquote, br.
// Anything else pasted in (fonts, colours, scripts) is dropped by the editor schema.

interface Props {
  value: string;
  onChange: (html: string) => void;
}

export function RichEditor({ value, onChange }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] }, code: false, codeBlock: false, strike: false, horizontalRule: false }),
      Link.configure({ openOnClick: false, autolink: false, HTMLAttributes: { rel: null, target: null } }),
      // base64 images only exist in demo mode; the sanitiser removes them otherwise
      Image.configure({ inline: false, allowBase64: true }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
    ],
    content: value,
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? "" : editor.getHTML()),
  });

  // Load content when an existing post arrives
  useEffect(() => {
    if (editor && value !== editor.getHTML() && (editor.isEmpty || !editor.isFocused)) {
      editor.commands.setContent(value || "", false);
    }
  }, [value, editor]);

  const addImage = async (file: File) => {
    if (!editor) return;
    if (!IMAGE_TYPES.includes(file.type)) return alert("Use a WebP, JPEG or PNG image.");
    if (file.size > LIMITS.inlineBytes) return alert(`Image is too large. Max ${LIMITS.inlineBytes / 1024} KB.`);
    const alt = prompt("Describe the image (alt text, required):")?.trim();
    if (!alt) return alert("Alt text is required.");
    try {
      const url = await api.uploadImage(file, "inline");
      editor.chain().focus().setImage({ src: url, alt }).run();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  if (!editor) return null;

  return (
    <div className="rte">
      <Toolbar editor={editor} onImage={() => fileRef.current?.click()} />
      <EditorContent editor={editor} className="rte-content prose" />
      <input
        ref={fileRef}
        type="file"
        accept={IMAGE_TYPES.join(",")}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) addImage(f);
        }}
      />
    </div>
  );
}

function Toolbar({ editor, onImage }: { editor: Editor; onImage: () => void }) {
  const btn = (label: string, active: boolean, run: () => void, title = label) => (
    <button type="button" title={title} className={`tb ${active ? "tb-active" : ""}`} onMouseDown={(e) => e.preventDefault()} onClick={run}>
      {label}
    </button>
  );

  const setLink = () => {
    const prev = editor.getAttributes("link").href as string | undefined;
    const href = prompt("Link (site path like /buy or /blog/304-vs-316, or a full https:// URL). Empty to remove:", prev ?? "")?.trim();
    if (href === undefined) return;
    if (!href) return editor.chain().focus().unsetLink().run();
    if (!/^\/(?!\/)/.test(href) && !/^https:\/\//.test(href)) return alert("Use a path starting with / or an https:// link.");
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
  };

  const inTable = editor.isActive("table");

  return (
    <div className="rte-toolbar">
      {btn("P", editor.isActive("paragraph"), () => editor.chain().focus().setParagraph().run(), "Paragraph")}
      {btn("H2", editor.isActive("heading", { level: 2 }), () => editor.chain().focus().toggleHeading({ level: 2 }).run(), "Section heading (shows in 'In this post')")}
      {btn("H3", editor.isActive("heading", { level: 3 }), () => editor.chain().focus().toggleHeading({ level: 3 }).run(), "Sub heading")}
      <span className="tb-sep" />
      {btn("B", editor.isActive("bold"), () => editor.chain().focus().toggleBold().run(), "Bold")}
      {btn("I", editor.isActive("italic"), () => editor.chain().focus().toggleItalic().run(), "Italic")}
      {btn("Link", editor.isActive("link"), setLink)}
      <span className="tb-sep" />
      {btn("• List", editor.isActive("bulletList"), () => editor.chain().focus().toggleBulletList().run())}
      {btn("1. List", editor.isActive("orderedList"), () => editor.chain().focus().toggleOrderedList().run())}
      {btn("Quote", editor.isActive("blockquote"), () => editor.chain().focus().toggleBlockquote().run())}
      <span className="tb-sep" />
      {btn("Image", false, onImage)}
      {btn("Table", inTable, () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), "Insert table")}
      {inTable && (
        <>
          {btn("+Row", false, () => editor.chain().focus().addRowAfter().run())}
          {btn("+Col", false, () => editor.chain().focus().addColumnAfter().run())}
          {btn("−Row", false, () => editor.chain().focus().deleteRow().run())}
          {btn("−Col", false, () => editor.chain().focus().deleteColumn().run())}
          {btn("✕Table", false, () => editor.chain().focus().deleteTable().run())}
        </>
      )}
      <span className="tb-sep" />
      {btn("Undo", false, () => editor.chain().focus().undo().run())}
      {btn("Redo", false, () => editor.chain().focus().redo().run())}
    </div>
  );
}
