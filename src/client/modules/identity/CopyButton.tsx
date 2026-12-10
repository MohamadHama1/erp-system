// Copies text for the person (the 2FA key, the backup codes) and says whether it worked, in a live
// region next to the button, so a screen reader hears it too.
import { Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

export function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<'copied' | 'copyFailed' | undefined>();

  // "Copied" goes away after a while; a failure stays until the next try.
  useEffect(() => {
    if (status !== 'copied') return;
    const timer = setTimeout(() => setStatus(undefined), 4000);
    return () => clearTimeout(timer);
  }, [status]);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('copied');
    } catch {
      setStatus('copyFailed');
    }
  }

  return (
    <>
      <button type="button" className="button-secondary" onClick={() => void copy()}>
        <Copy className="button-icon" aria-hidden="true" />
        {label}
      </button>
      <span role="status" className="copy-status" data-status={status}>
        {status === undefined ? '' : t(`identity.twoFactor.${status}`)}
      </span>
    </>
  );
}
