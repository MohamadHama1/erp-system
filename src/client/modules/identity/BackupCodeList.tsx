// Backup codes, shown once (SPEC-identity §8, T20): the ten codes, and two ways to keep them, a copy
// and a text file. Setup and "Get new backup codes" both show them this way.
import { Download } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CopyButton } from './CopyButton.tsx';
import { backupCodesFile } from './two-factor-format.ts';

interface BackupCodeListProps {
  codes: readonly string[];
  email: string;
  company: string;
  workspace: string;
}

export function BackupCodeList({ codes, email, company, workspace }: BackupCodeListProps) {
  const { t } = useTranslation();
  const text = backupCodesFile(t('identity.backupCodes.fileHeading', { email, company }), codes);

  function download(): void {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `erp-system-backup-codes-${workspace}.txt`;
    link.click();
    // Some browsers read the file only after the click returns.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="backup-codes">
      <ul className="backup-code-list" dir="ltr" aria-label={t('identity.backupCodes.listLabel')}>
        {codes.map((code) => (
          <li key={code} className="backup-code">
            {code}
          </li>
        ))}
      </ul>
      <div className="button-row">
        <button type="button" className="button-secondary" onClick={download}>
          <Download className="button-icon" aria-hidden="true" />
          {t('identity.backupCodes.download')}
        </button>
        <CopyButton text={codes.join('\n')} label={t('identity.backupCodes.copy')} />
      </div>
    </div>
  );
}
