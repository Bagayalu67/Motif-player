export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (window.electronAPI?.copyText) {
      const ok = await window.electronAPI.copyText(text);
      if (ok) return true;
    }
  } catch (e) {
    /* fall through to web APIs */
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    /* fall through to legacy API */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) {
    return false;
  }
}
