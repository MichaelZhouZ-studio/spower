/**
 * v0.6.0 Step 4: on-demand signed self-update UI for `.ppjs.html` distribution.
 * Signed code channel only; never sends document contents, file name or user ID.
 * The on-disk old file is never touched — the updated shell is handed back as a
 * NEW download so the original remains its own rollback copy.
 */
import { useEffect, useState } from "react";
import { DISTRIBUTION_PUBLIC_KEY } from "../ppjshtml/publicKey";
import { DISTRIBUTION_APP_ID, DISTRIBUTION_MANIFEST_URL, autoCheckEnabled,
  buildUpdatedHtml, checkForUpdates, setAutoCheck, type ReleaseInfo } from "../ppjshtml/signing";
import { readEmbeddedJson } from "./embeddedDoc";

const APP_VERSION = "0.6.0";

export function DistUpdatePanel(): React.JSX.Element {
  const [status, setStatus] = useState("按需检查（默认不自动联网）");
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(() => autoCheckEnabled());
  const [release, setRelease] = useState<ReleaseInfo | null>(null);

  const check = async () => {
    setBusy(true);
    setStatus("正在向静态地址发起裸 GET 检查…");
    try {
      const res = await fetch(DISTRIBUTION_MANIFEST_URL, { cache: "no-store" });
      if (!res.ok) throw new Error(`release server answered ${res.status}`);
      const raw = await res.text();
      const result = await checkForUpdates(raw, DISTRIBUTION_PUBLIC_KEY, APP_VERSION, DISTRIBUTION_APP_ID);
      if (result.status === "current") setStatus(`已是最新版本（v${result.version}）`);
      else if (result.status === "offline") setStatus(result.message);
      else if (result.status === "error") setStatus(`更新已拒绝：${result.message}`);
      else {
        setRelease(result.release);
        setStatus(`发现 v${result.version}（签名有效，等待下载安装）`);
      }
    } catch (e) {
      setStatus(`检查失败：${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  // Only when the user opts in does boot issue one bare GET manifest request.
  useEffect(() => { if (autoCheckEnabled()) void check(); }, []);

  const apply = async () => {
    if (!release) return;
    setBusy(true);
    setStatus("正在下载并校验 sha256…");
    try {
      const res = await fetch(release.url, { cache: "no-store" });
      if (!res.ok) throw new Error(`downloading the update failed (${res.status})`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const currentDoc = readEmbeddedJson();
      const html = await buildUpdatedHtml(bytes, currentDoc, release);
      const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "spower-updated.ppjs.html";
      a.click();
      URL.revokeObjectURL(url);
      setStatus(`已生成 v${release.version} 新文件；磁盘上的旧文件原样保留作回滚`);
    } catch (e) {
      setStatus(`更新已拒绝：${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sp-about-update" data-sp-dist-update="1">
      <p className="sp-muted">单文件分发态签名更新（ECDSA P-256 / SHA-256 · 裸 GET · 不带任何标识符）</p>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button disabled={busy} onClick={() => void check()}>检查更新</button>
        {release && <button disabled={busy} onClick={() => void apply()}>下载并安装 v{release.version}</button>}
        <label>
          <input type="checkbox" checked={auto} onChange={(e) => { setAuto(e.target.checked); setAutoCheck(e.target.checked); }} />
          启动时自动检查（默认关闭）
        </label>
      </div>
      <p role="status">{status}</p>
      <p className="sp-muted">版本只升不降；回滚请发布更高版本回退代码。密钥丢失会孤儿化整个更新通道，首版仍需手动下载一次。</p>
    </div>
  );
}
