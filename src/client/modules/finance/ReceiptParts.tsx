// An expense's receipt on the page (SPEC-finance §7, §14, T50): choosing one, seeing what will be sent,
// and showing the one it has.
// - What will be sent is drawn on a canvas: the CSP allows no picture from the browser's own memory,
//   and stays that way.
// - A photo is shown and opens in its full size. A PDF is only ever downloaded.
import { Camera, Download, Expand, FileText, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Expense } from '../../../shared/finance/expense.ts';
import { describedBy, Messages } from '../../components/ui/fields.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { saveFile } from '../../lib/save-file.ts';
import { useSession } from '../identity/session.tsx';
import {
  prepareReceipt,
  receiptAccept,
  type PickedReceipt,
  type ReceiptProblem,
} from './receipt-file.ts';

/** "240 kB" or "1.2 MB", as the reader writes numbers. */
function sizeText(bytes: number, language: string): string {
  const isSmall = bytes < 1_000_000;
  return new Intl.NumberFormat(language, {
    style: 'unit',
    unit: isSmall ? 'kilobyte' : 'megabyte',
    maximumFractionDigits: isSmall ? 0 : 1,
  }).format(isSmall ? Math.max(1, bytes / 1000) : bytes / 1_000_000);
}

function Pdf({ bytes }: { bytes: number }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  return (
    <p className="receipt-pdf">
      <FileText className="receipt-pdf-icon" aria-hidden="true" />
      {t('expenses.receipt.pdf', { size: sizeText(bytes, language) })}
    </p>
  );
}

/** The picture that will be sent, not the one that was picked. */
function PickedPhoto({ file }: { file: Blob }) {
  const { t } = useTranslation();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let isCurrent = true;
    createImageBitmap(file)
      .then((picture) => {
        const target = canvas.current;
        if (isCurrent && target !== null) {
          Object.assign(target, { width: picture.width, height: picture.height });
          target.getContext('2d')?.drawImage(picture, 0, 0);
        }
        picture.close();
      })
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [file]);
  return (
    <canvas
      ref={canvas}
      className="receipt-photo"
      role="img"
      aria-label={t('expenses.receipt.picked')}
    />
  );
}

/** Why a receipt wasn't taken, in words. */
function useProblemText(problem: ReceiptProblem | undefined): string | undefined {
  const { t } = useTranslation();
  const { session } = useSession();
  if (problem === undefined) return undefined;
  return problem === 'full'
    ? t('expenses.receipt.errors.full', { company: session.workspace.name })
    : t(`expenses.receipt.errors.${problem}`);
}

interface ReceiptFieldProps {
  id: string;
  /** The one that will be sent. */
  picked: PickedReceipt | undefined;
  /** The one the expense has already, unless it's to go. */
  current?: { expense: Expense; path: string } | undefined;
  problem: ReceiptProblem | undefined;
  onPick: (receipt: PickedReceipt) => void;
  onProblem: (problem: ReceiptProblem) => void;
  onRemove: () => void;
}

/** Choosing a receipt. On a phone, its one button offers the camera and the photos. */
export function ReceiptField({
  id,
  picked,
  current,
  problem,
  onPick,
  onProblem,
  onRemove,
}: ReceiptFieldProps) {
  const { t } = useTranslation();
  const [isPreparing, setIsPreparing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const hasOne = picked !== undefined || current !== undefined;
  const error = useProblemText(problem);

  async function pick(file: File): Promise<void> {
    setIsPreparing(true);
    const prepared = await prepareReceipt(file).catch(() => 'failed' as const);
    setIsPreparing(false);
    if (input.current !== null) input.current.value = ''; // so the same file can be picked again
    if (typeof prepared === 'string') onProblem(prepared);
    else onPick(prepared);
  }

  const action = hasOne ? t('expenses.receipt.replace') : t('expenses.receipt.add');
  return (
    <div className="receipt-field">
      {picked !== undefined && (
        <div className="receipt-frame">
          {picked.type === 'pdf' ? (
            <Pdf bytes={picked.file.size} />
          ) : (
            <PickedPhoto file={picked.file} />
          )}
        </div>
      )}
      {picked === undefined && current !== undefined && <ReceiptOf {...current} />}
      <input
        ref={input}
        type="file"
        accept={receiptAccept}
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file !== undefined) void pick(file);
        }}
      />
      <div className={hasOne ? 'button-row' : undefined}>
        <button
          id={id}
          ref={button}
          type="button"
          className={hasOne ? 'button-secondary' : 'receipt-add'}
          aria-busy={isPreparing}
          aria-describedby={describedBy(id, true, error !== undefined)}
          onClick={() => {
            if (!isPreparing) input.current?.click();
          }}
        >
          <Camera className="button-icon" aria-hidden="true" />
          {isPreparing ? t('expenses.receipt.preparing') : action}
        </button>
        {hasOne && (
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              onRemove();
              // The button that was pressed is gone.
              button.current?.focus();
            }}
          >
            <Trash2 className="button-icon" aria-hidden="true" />
            {t('expenses.receipt.remove')}
          </button>
        )}
      </div>
      <Messages id={id} hint={t('expenses.receipt.hint')} error={error} />
    </div>
  );
}

/** The receipt an expense has. */
export function ReceiptOf({ expense, path }: { expense: Expense; path: string }) {
  const { t } = useTranslation();
  const [isDamaged, setIsDamaged] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const { receipt, supplier, spentOn } = expense;
  if (receipt === null) return null;
  // Another receipt is another address, so the browser doesn't show the old one again.
  const src = `${path}/receipt?v=${encodeURIComponent(receipt.added.at)}`;

  async function download(): Promise<void> {
    if (isBusy) return;
    setIsBusy(true);
    try {
      const got = await api.getFile(`${path}/receipt`, `receipt-${spentOn}.pdf`);
      if (got !== undefined) saveFile(got.file, got.name);
    } catch (error) {
      setIsDamaged(!(error instanceof ApiError && error.status === 401));
    } finally {
      setIsBusy(false);
    }
  }

  if (isDamaged) {
    return (
      <p className="form-alert receipt-damaged" role="alert">
        {t('expenses.receipt.damaged')}
      </p>
    );
  }
  return (
    <div className="receipt-frame">
      {receipt.type === 'pdf' ? (
        <>
          <Pdf bytes={receipt.bytes} />
          <button
            type="button"
            className="button-secondary"
            aria-busy={isBusy}
            onClick={() => void download()}
          >
            <Download className="button-icon" aria-hidden="true" />
            {t('expenses.receipt.download')}
          </button>
        </>
      ) : (
        <a href={src} target="_blank" rel="noreferrer" className="receipt-open">
          <img
            className="receipt-photo"
            src={src}
            alt={t('expenses.receipt.alt', { supplier })}
            onError={() => setIsDamaged(true)}
          />
          <span className="receipt-open-hint">
            <Expand className="button-icon" aria-hidden="true" />
            {t('expenses.receipt.open')}
          </span>
        </a>
      )}
    </div>
  );
}
