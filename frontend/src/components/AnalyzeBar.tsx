import { useRef, useState } from "react";
import { ArrowRight, FolderGit2, Github, Loader2, Upload } from "lucide-react";
import { useStore } from "../lib/store";
import { uploadZip } from "../lib/api";

/** A local filesystem path (so we can analyze a repo in place and write fixes
 * back to it) rather than a GitHub URL. */
const isLocalPath = (v: string) => /^(~|\.{0,2}\/|[A-Za-z]:[\\/])/.test(v);

export default function AnalyzeBar({ autoFocus = false }: { autoFocus?: boolean }) {
  const analyze = useStore((s) => s.analyze);
  const [url, setUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const local = isLocalPath(url.trim());

  const submit = () => {
    const v = url.trim();
    if (!v) {
      setErr("Enter a GitHub URL or a local path like ~/code/my-app");
      return;
    }
    analyze(local ? { source: "local", path: v } : { source: "github", url: v });
  };

  const onFile = async (file: File) => {
    setErr(null);
    setUploading(true);
    try {
      const { upload_id } = await uploadZip(file);
      analyze({ source: "upload", upload_id });
    } catch (e: any) {
      setErr(e.message || "Upload failed");
      setUploading(false);
    }
  };

  return (
    <div className="w-full">
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="flex-1 flex items-center gap-2.5 input py-0 pl-3.5 pr-[5px] h-[46px] focus-within:border-line-strong focus-within:ring-1 focus-within:ring-white/10">
          {local ? (
            <FolderGit2 size={16} className="text-sev-low shrink-0" />
          ) : (
            <Github size={16} className="text-fg-tertiary shrink-0" />
          )}
          <input
            autoFocus={autoFocus}
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setErr(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            placeholder="github.com/owner/repo  ·  or a local path like ~/code/my-app"
            className="flex-1 bg-transparent outline-none text-[14px] text-fg placeholder:text-fg-tertiary h-full"
          />
          <button onClick={submit} className="btn-primary h-[36px] px-3.5 shrink-0">
            Analyze
            <ArrowRight size={15} />
          </button>
        </div>
        <button
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="btn-outline h-[46px] px-4 shrink-0"
        >
          {uploading ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
          {uploading ? "Uploading…" : "Upload ZIP"}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".zip"
          className="hidden"
          onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
        />
      </div>
      {err && <div className="text-[12.5px] text-sev-high mt-2">{err}</div>}
    </div>
  );
}
