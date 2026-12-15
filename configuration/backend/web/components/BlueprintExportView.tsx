import { useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderArchive, Smartphone } from 'lucide-react';
import { MOBILE_BLUEPRINT_FILES } from '../data/mobileBlueprint.ts';
import { getMemorySession } from '../lib/api.ts';

export function BlueprintExportView() {
  const [selectedPath, setSelectedPath] = useState(MOBILE_BLUEPRINT_FILES[0].path);
  const [copied, setCopied] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);

  const selectedFile =
    MOBILE_BLUEPRINT_FILES.find((f) => f.path === selectedPath) || MOBILE_BLUEPRINT_FILES[0];

  async function copyContent() {
    await navigator.clipboard.writeText(selectedFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  function downloadCurrentFile() {
    const blob = new Blob([selectedFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = selectedFile.path.split('/').pop() || 'code.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function downloadProjectZip() {
    setDownloadingZip(true);
    try {
      const session = getMemorySession();
      const res = await fetch('/api/export/zip', {
        headers: session?.accessToken ? { Authorization: `Bearer ${session.accessToken}` } : {},
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'misaina-auto-like-configuration.zip';
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingZip(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#17253D] tracking-tight">
            APK &amp; Code
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 font-mono">
            configuration/mobile · configuration/backend
          </p>
        </div>

        <button
          type="button"
          disabled={downloadingZip}
          onClick={() => void downloadProjectZip()}
          className="min-h-[44px] px-4 rounded-xl bg-[#F25C2A] hover:bg-[#dc4e1f] text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-60 transition-colors cursor-pointer"
        >
          <FolderArchive className="w-4 h-4" />
          <span>
            {downloadingZip ? 'Préparation...' : 'Télécharger configuration (.zip)'}
          </span>
        </button>
      </div>

      {/* APK Conversion Guide */}
      <div className="rounded-3xl bg-white border border-slate-200/80 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#F25C2A]/10 text-[#F25C2A] flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#17253D]">Build APK</h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono">
              configuration/mobile
            </p>
          </div>
        </div>
        <code className="px-3.5 py-2 rounded-xl bg-slate-900 text-orange-300 text-xs font-mono whitespace-nowrap">
          npm install &amp;&amp; npx eas build -p android --profile preview
        </code>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 rounded-3xl bg-white border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
          {MOBILE_BLUEPRINT_FILES.map((file) => {
            const active = file.path === selectedFile.path;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedPath(file.path)}
                className={`w-full text-left p-4 transition-colors cursor-pointer ${
                  active ? 'bg-orange-50/70' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileCode2
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-[#F25C2A]' : 'text-slate-400'
                      }`}
                    />
                    <span className="text-xs font-mono font-semibold text-[#17253D] truncate">
                      {file.path}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-400 shrink-0">
                    {file.category}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">{file.summary}</p>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-8 rounded-3xl bg-[#0F172A] text-slate-100 overflow-hidden border border-slate-800">
          <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-mono text-orange-300 truncate">
              {selectedFile.path}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void copyContent()}
                className="min-h-[36px] px-3 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copied ? 'Copié' : 'Copier'}</span>
              </button>
              <button
                type="button"
                onClick={downloadCurrentFile}
                className="min-h-[36px] px-3 rounded-lg bg-[#F25C2A] hover:bg-[#dc4e1f] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Télécharger</span>
              </button>
            </div>
          </div>
          <pre className="p-5 text-xs font-mono leading-relaxed overflow-x-auto max-h-[520px]">
            <code>{selectedFile.content}</code>
          </pre>
        </div>
      </div>
    </div>
  );
}
