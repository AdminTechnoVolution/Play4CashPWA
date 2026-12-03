import React, { useEffect, useState } from 'react';
import { IonInput } from '@ionic/react';
import {
  alertCircleOutline, checkmarkCircle, closeCircleOutline, hourglassOutline, informationCircleOutline, mailOutline, paperPlaneOutline,
  shieldCheckmarkOutline, timeOutline, warningOutline,
} from 'ionicons/icons';
import { paymentsApi } from '../../data/network/PaymentsApi';
import type { PaymentNetwork, PaymentOrder, WithdrawalEstimate, WithdrawalQuote } from '../../data/network/PaymentsApi';
import { getUserAccount } from '../../data/auth/AuthSessionStore';
import { formatApiMessageForDisplay } from '../../i18n/ApiMessageDisplay';
import { useT } from '../../i18n/translations';
import { useDashboardStore } from '../../store/dashboardStore';
import { SovereignPrimaryButton, SovereignSecondaryButton } from '../../ui/components/SovereignButton';
import {
  BalanceHero, chains, failedStatuses, fieldInputStyle, formatUsdt, isValidAmount, Label, NetworkPicker, Notice, OrderHeader,
  PaymentsLayout, Receipt, requestKey, ReturnRequestCard, Steps, success, terminal, useOrderPolling, ChainStatusPanel,
} from './PaymentUi';
import type { Balance } from './PaymentUi';

const QUOTE_TTL_MS = 120000;
/** Eligibility refusals: the player cannot withdraw by the normal flow and may only ask for a supervised return. */
const WITHDRAWAL_BLOCKED = new Set(['PAYMENTS_USER_NOT_ACTIVE', 'PAYMENTS_ADULT_REQUIRED']);
const ESTIMATE_DEBOUNCE_MS = 450;

/** Address shape per payout network, checked before asking NOWPayments (which still validates it). */
const ADDRESS_FORMATS: Record<string, RegExp> = {
  POLYGON: /^0x[0-9a-fA-F]{40}$/,
  TRC20: /^T[1-9A-HJ-NP-Za-km-z]{33}$/,
};
/** One-line explanation of which addresses a payout network accepts. */
const NETWORK_NOTICE: Record<string, string> = { POLYGON: 'withdraw_polygon_only', TRC20: 'withdraw_trc20_only' };

/** Exact USDT subtraction on 6-decimal strings (display only; the server decides what is debited). */
function minusUsdt(a: string, b: string): string {
  const micro = (v: string) => {
    const negative = v.trim().startsWith('-');
    const [whole = '0', fraction = ''] = v.trim().replace('-', '').split('.');
    const value = BigInt(whole || '0') * 1_000_000n + BigInt((fraction + '000000').slice(0, 6));
    return negative ? -value : value;
  };
  const diff = micro(a) - micro(b);
  const abs = diff < 0n ? -diff : diff;
  return `${diff < 0n ? '-' : ''}${abs / 1_000_000n}.${String(abs % 1_000_000n).padStart(6, '0')}`;
}

/** 0 = email verification, 1 = balance reserved, 2 = on-chain payout, 4 = completed (all stages done). */
function progressStep(status: string): number {
  if (status === 'confirmed') return 4;
  if (['submitting', 'processing', 'verification_pending', 'uncertain'].includes(status)) return 2;
  if (['review', 'reserved'].includes(status)) return 1;
  return 0;
}

const WithdrawalPage: React.FC = () => {
  const t = useT();
  const { refreshAccount } = useDashboardStore();
  const storageKey = `p4c:payment:${getUserAccount()?.id ?? ''}:withdrawal`;
  const [networks, setNetworks] = useState<PaymentNetwork[] | null>(null);
  const [network, setNetwork] = useState('');
  const [address, setAddress] = useState('');
  const [amount, setAmount] = useState('');
  const [balance, setBalance] = useState<Balance | null>(null);
  const [quote, setQuote] = useState<WithdrawalQuote | null>(null);
  const [order, setOrder] = useState<PaymentOrder | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [estimate, setEstimate] = useState<WithdrawalEstimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [blocked, setBlocked] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [funds, all] = await Promise.all([paymentsApi.balance(), paymentsApi.networks()]);
        if (!active) return;
        // Payouts only leave from the payout wallet network (Polygon); the server enforces it too.
        const rows = all.filter(n => n.withdrawable === true);
        setBalance(funds); setNetworks(rows); setNetwork(rows[0]?.network ?? '');
        const id = sessionStorage.getItem(`${storageKey}:order`);
        if (id) { const current = await paymentsApi.order(id); if (active) setOrder(current); }
      } catch (e) {
        if (active) { setNetworks(current => current ?? []); setError(formatApiMessageForDisplay((e as Error).message)); }
      }
    })();
    return () => { active = false; };
  }, [storageKey]);

  useOrderPolling(order, (next, funds) => { setOrder(next); setBalance(funds); });

  // Live cost while typing: fee, total debited and the most the player can receive. Stale replies are dropped.
  const validAmount = isValidAmount(amount);
  useEffect(() => {
    if (!network || order || quote) return;
    let active = true;
    setEstimating(true);
    const timer = setTimeout(async () => {
      try {
        const next = await paymentsApi.withdrawalEstimate(network, validAmount ? amount : undefined);
        if (active) setEstimate(next);
      } catch (e) {
        if (!active) return;
        const code = (e as Error).message;
        if (WITHDRAWAL_BLOCKED.has(code)) setBlocked(code);
        setEstimate(current => (current ? { ...current, requested: null } : null));
      } finally {
        if (active) setEstimating(false);
      }
    }, ESTIMATE_DEBOUNCE_MS);
    return () => { active = false; clearTimeout(timer); };
  }, [network, amount, validAmount, order, quote, balance?.available]);

  const perform = async (work: () => Promise<void>) => {
    setLoading(true); setError('');
    try { await work(); } catch (e) {
      const code = (e as Error).message;
      if (WITHDRAWAL_BLOCKED.has(code)) setBlocked(code);
      else setError(formatApiMessageForDisplay(code));
    } finally { setLoading(false); }
  };
  const remember = (next: PaymentOrder) => { setOrder(next); sessionStorage.setItem(`${storageKey}:order`, next.id); };
  const requestQuote = () => perform(async () => setQuote(await paymentsApi.quote(network, address.trim(), amount)));
  const confirm = (current: WithdrawalQuote) => perform(async () => remember(await paymentsApi.withdraw(requestKey(storageKey, { quoteId: current.id }), current.id)));
  const verify = (code: string) => perform(async () => {
    if (!order) return;
    remember(await paymentsApi.verify(order.id, code, requestKey(storageKey, { verifyOrderId: order.id })));
    setBalance(await paymentsApi.balance());
    refreshAccount();
  });
  const reset = () => {
    sessionStorage.removeItem(`${storageKey}:order`); sessionStorage.removeItem(`${storageKey}:request`);
    setOrder(null); setQuote(null); setAmount(''); setError('');
  };

  const exceedsBalance = !!balance && validAmount && Number(amount) > Number(balance.available);
  const amountError = amount && !validAmount ? t('recharge_error_amount_invalid')
    : exceedsBalance ? t('withdrawal_amount_exceeds_balance').replace('%s', `${formatUsdt(balance!.available)} USDT`) : '';
  // Only trust a preview computed for exactly what is in the field.
  const preview = validAmount && estimate?.requested && Number(estimate.requested.net) === Number(amount) ? estimate.requested : null;
  const feeDoesNotFit = !!preview && !preview.enough;
  const maxNet = estimate?.maxNet ?? null;
  const cannotCoverFee = maxNet !== null && Number(maxNet) <= 0;
  const activeNetwork = order?.network ?? quote?.network ?? network;
  const trimmedAddress = address.trim();
  const addressFormat = ADDRESS_FORMATS[network];
  const addressError = trimmedAddress && addressFormat && !addressFormat.test(trimmedAddress)
    ? t('withdraw_address_format_invalid').replace('%s', network === 'POLYGON' ? t('withdraw_address_format_polygon') : network) : '';

  const pasteAddress = async () => {
    try { setAddress((await navigator.clipboard.readText()).trim()); setQuote(null); } catch { /* clipboard not available */ }
  };

  return (
    <PaymentsLayout title={t('withdrawal_title')}>
      <BalanceHero balance={balance} direction="withdrawal" network={activeNetwork} />

      {error && <Notice icon={alertCircleOutline} tone="error" role="alert"><p>{error}</p></Notice>}

      {order ? (
        <WithdrawalOrderCard order={order} loading={loading} onVerify={verify} onNew={reset} />
      ) : blocked ? (
        <>
          <Notice icon={alertCircleOutline} tone="error" role="alert">
            <p>{formatApiMessageForDisplay(blocked)} {t('withdraw_blocked_return_hint')}</p>
          </Notice>
          <ReturnRequestCard storageKey={storageKey} />
        </>
      ) : quote ? (
        <QuoteCard quote={quote} balance={balance} loading={loading} onConfirm={() => confirm(quote)} onRefresh={requestQuote} onEdit={() => setQuote(null)} />
      ) : (
        <div className="p4c-card">
          <p className="p4c-card-title">{t('withdrawal_destination')}</p>
          <NetworkPicker networks={networks} value={network} disabled={loading} onChange={setNetwork} />
          {networks?.length === 1 && NETWORK_NOTICE[networks[0].network] && (
            <Notice icon={informationCircleOutline}><p>{t(NETWORK_NOTICE[networks[0].network])}</p></Notice>
          )}

          <Label htmlFor="withdraw-address">{t('withdraw_address_label')}</Label>
          <div className={`p4c-field${addressError ? ' p4c-field--error' : ''}`}>
            <IonInput id="withdraw-address" className="p4c-mono" value={address} disabled={loading} autocapitalize="off" spellcheck={false}
              placeholder={t('withdraw_address_placeholder').replace('%s', network || 'USDT')}
              onIonInput={e => setAddress(String(e.detail.value ?? ''))} style={{ ...fieldInputStyle, fontSize: '13px' }} />
            {typeof navigator !== 'undefined' && !!navigator.clipboard?.readText && (
              <button type="button" className="p4c-field-action" disabled={loading} onClick={pasteAddress}>{t('withdraw_paste')}</button>
            )}
          </div>
          <p className="p4c-hint p4c-hint--error">{addressError}</p>

          <Label htmlFor="withdraw-amount">{t('withdraw_amount_label')}</Label>
          <div className={`p4c-field${amountError ? ' p4c-field--error' : ''}`}>
            <IonInput id="withdraw-amount" className="p4c-mono" inputmode="decimal" placeholder="0.00" value={amount} disabled={loading}
              onIonInput={e => setAmount(String(e.detail.value ?? '').trim())} style={{ ...fieldInputStyle, fontSize: '18px', fontWeight: 700 }} />
            <span className="p4c-field-suffix">USDT</span>
          </div>
          <p className="p4c-hint p4c-hint--error">{amountError}</p>
          {!amountError && maxNet !== null && (
            <div className="p4c-max-row">
              {cannotCoverFee ? <span>{t('withdraw_balance_too_low_for_fee')}</span> : (
                <>
                  <span>{t('withdraw_max_receivable').replace('%s', `${formatUsdt(maxNet)} USDT`)}</span>
                  <button type="button" className="p4c-field-action" disabled={loading}
                    onClick={() => setAmount(formatUsdt(maxNet).replace(/,/g, ''))}>{t('withdraw_use_max')}</button>
                </>
              )}
            </div>
          )}

          {validAmount && !exceedsBalance && (
            <div aria-live="polite">
              {preview ? (
                <Receipt rows={[
                  [t('withdraw_receive'), <span className="p4c-mono">{formatUsdt(preview.net)} USDT</span>],
                  [t('withdraw_fee_estimated'), <span className="p4c-mono">+ {formatUsdt(preview.fee)} USDT</span>],
                  [t('withdraw_total'), <span className="p4c-mono">{formatUsdt(preview.total)} USDT</span>, true],
                  ...(balance && preview.enough
                    ? [[t('withdraw_balance_after'), <span className="p4c-mono">{formatUsdt(minusUsdt(balance.available, preview.total))} USDT</span>] as [string, React.ReactNode]]
                    : []),
                ]} />
              ) : (
                <p className="p4c-hint">{estimating ? t('withdraw_estimating') : ''}</p>
              )}
              {feeDoesNotFit && balance && (
                <Notice icon={alertCircleOutline} tone="error" role="alert">
                  <p>{t('withdraw_total_exceeds_balance')
                    .replace('{total}', `${formatUsdt(preview!.total)} USDT`)
                    .replace('{balance}', `${formatUsdt(balance.available)} USDT`)
                    .replace('{max}', `${formatUsdt(maxNet ?? '0')} USDT`)}</p>
                </Notice>
              )}
            </div>
          )}

          <Notice icon={informationCircleOutline}><p>{t('withdraw_fee_explainer')}</p></Notice>

          <SovereignPrimaryButton onClick={requestQuote} loading={loading}
            disabled={!validAmount || exceedsBalance || feeDoesNotFit || cannotCoverFee || !network || trimmedAddress.length < 10 || !!addressError}>
            {t('withdraw_quote_button')}
          </SovereignPrimaryButton>
        </div>
      )}
    </PaymentsLayout>
  );
};

/* ── Quote review ── */

const QuoteCard: React.FC<{
  quote: WithdrawalQuote; balance: Balance | null; loading: boolean; onConfirm: () => void; onRefresh: () => void; onEdit: () => void;
}> = ({ quote, balance, loading, onConfirm, onRefresh, onEdit }) => {
  const t = useT();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const remaining = Math.max(0, new Date(quote.expiresAt).getTime() - now);
  const expired = remaining === 0;
  const insufficient = !!balance && Number(quote.amount) > Number(balance.available);

  return (
    <div className="p4c-card">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '16px' }}>
        <p className="p4c-card-title" style={{ margin: 0 }}>{t('withdraw_review_title')}</p>
        <CountdownRing remaining={remaining} label={t('withdraw_quote_expires')} />
      </div>

      <Receipt rows={[
        [t('transaction_label_network'), <NetworkTag network={quote.network} />],
        [t('withdraw_address_label'), <span className="p4c-mono">{quote.address}</span>],
        [t('withdraw_fee'), <span className="p4c-mono">{formatUsdt(quote.fee)} USDT</span>],
        [t('withdraw_total'), <span className="p4c-mono">{formatUsdt(quote.amount)} USDT</span>],
        [t('withdraw_receive'), <span className="p4c-mono">{formatUsdt(quote.net)} USDT</span>, true],
        ...(balance && !insufficient
          ? [[t('withdraw_balance_after'), <span className="p4c-mono">{formatUsdt(minusUsdt(balance.available, quote.amount))} USDT</span>] as [string, React.ReactNode]]
          : []),
      ]} />
      <p className="p4c-hint" style={{ marginTop: '-6px' }}>{t('withdraw_fee_locked_note')}</p>

      {insufficient && (
        <Notice icon={alertCircleOutline} tone="error">
          <p>{t('withdraw_total_exceeds_balance')
            .replace('{total}', `${formatUsdt(quote.amount)} USDT`)
            .replace('{balance}', `${formatUsdt(balance!.available)} USDT`)
            .replace('{max}', `${formatUsdt(minusUsdt(balance!.available, quote.fee).startsWith('-') ? '0' : minusUsdt(balance!.available, quote.fee))} USDT`)}</p>
        </Notice>
      )}
      {expired ? (
        <Notice icon={timeOutline} tone="warning"><p>{t('withdraw_quote_expired')}</p></Notice>
      ) : (
        <Notice icon={shieldCheckmarkOutline} tone="warning"><p>{t('withdraw_irreversible_warning').replace('%s', quote.network)}</p></Notice>
      )}

      <div className="p4c-actions">
        {expired ? (
          <SovereignPrimaryButton onClick={onRefresh} loading={loading}>{t('withdraw_refresh_quote')}</SovereignPrimaryButton>
        ) : (
          <SovereignPrimaryButton onClick={onConfirm} loading={loading} disabled={insufficient}>{t('withdraw_confirm_button')}</SovereignPrimaryButton>
        )}
        <SovereignSecondaryButton onClick={onEdit} disabled={loading}>{t('withdraw_edit')}</SovereignSecondaryButton>
      </div>
    </div>
  );
};

/* ── Order tracking ── */

const WithdrawalOrderCard: React.FC<{ order: PaymentOrder; loading: boolean; onVerify: (code: string) => void; onNew: () => void }> = ({
  order, loading, onVerify, onNew,
}) => {
  const t = useT();
  const [code, setCode] = useState('');
  const isFailed = failedStatuses.has(order.status);
  const isConfirmed = order.status === 'confirmed';
  const color = isConfirmed ? success : isFailed ? 'var(--sovereign-error)' : 'var(--sovereign-gold)';
  const icon = isConfirmed ? checkmarkCircle : isFailed ? closeCircleOutline
    : order.status === 'pending_verify' ? mailOutline : order.status === 'review' ? hourglassOutline : paperPlaneOutline;
  const net = formatUsdt(order.net);

  return (
    <div className="p4c-card">
      <OrderHeader order={order} label={t(`withdraw_status_${order.status}`)} icon={icon} color={color} />
      {!isFailed && (
        <Steps step={progressStep(order.status)}
          labels={[t('withdraw_step_verify'), t('withdraw_step_reserve'), t('withdraw_step_send'), t('withdraw_step_done')]} />
      )}

      {isConfirmed && (
        <div className="p4c-result">
          <p className="p4c-result-amount p4c-mono" style={{ color: success }}>{net} USDT</p>
          <p className="p4c-result-text">{t('withdraw_sent_text').replace('%s', net)}</p>
        </div>
      )}

      {(isConfirmed || order.status === 'processing' || order.txHash) && !isFailed && <ChainStatusPanel order={order} />}
      {isConfirmed && <Notice icon={informationCircleOutline}><p>{t('withdraw_confirmed_delay_note')}</p></Notice>}

      {!isConfirmed && (
        <Receipt rows={[
          [t('withdraw_address_label'), <span className="p4c-mono">{order.address}</span>],
          [t('withdraw_fee'), <span className="p4c-mono">{formatUsdt(order.fee)} USDT</span>],
          [t('withdraw_total'), <span className="p4c-mono">{formatUsdt(order.amount)} USDT</span>],
          [t('withdraw_receive'), <span className="p4c-mono">{net} USDT</span>, true],
        ]} />
      )}

      {order.status === 'pending_verify' && (
        <>
          <Label htmlFor="withdraw-code">{t('withdraw_code_title')}</Label>
          <input id="withdraw-code" className="p4c-code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
            placeholder="······" value={code} disabled={loading} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          <p className="p4c-hint">{t('withdraw_code_hint')}</p>
          <SovereignPrimaryButton onClick={() => onVerify(code)} loading={loading} disabled={!/^\d{6}$/.test(code)}>
            {t('withdraw_verify_button')}
          </SovereignPrimaryButton>
        </>
      )}

      {order.status === 'review' && <Notice icon={hourglassOutline} tone="warning"><p>{t('withdraw_review_note')}</p></Notice>}
      {['reserved', 'submitting', 'processing', 'verification_pending'].includes(order.status) && (
        <p className="p4c-hint" style={{ margin: 0 }}>{t('withdraw_processing_note')}</p>
      )}
      {order.status === 'uncertain' && <p className="p4c-hint" style={{ margin: 0 }}>{t('deposit_uncertain_note')}</p>}
      {isFailed && (
        <Notice icon={warningOutline} tone="error">
          <p>{order.status === 'verification_delivery_failed' ? t('withdraw_delivery_failed_text')
            : order.reviewReason === 'provider_rejected' ? t('deposit_provider_rejected') : t('withdraw_failed_text')}</p>
        </Notice>
      )}

      {terminal.has(order.status) && (
        <div className="p4c-actions"><SovereignPrimaryButton onClick={onNew}>{t('withdraw_new_button')}</SovereignPrimaryButton></div>
      )}
    </div>
  );
};

/* ── Small pieces ── */

const NetworkTag: React.FC<{ network: string }> = ({ network }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 700 }}>
    <span className="p4c-network-dot" style={{ background: chains[network]?.color ?? 'var(--sovereign-gold)' }} />
    {network}{chains[network] ? ` · ${chains[network].name}` : ''}
  </span>
);

const CountdownRing: React.FC<{ remaining: number; label: string }> = ({ remaining, label }) => {
  const radius = 16;
  const circumference = 2 * Math.PI * radius;
  const fraction = Math.min(1, remaining / QUOTE_TTL_MS);
  const seconds = Math.ceil(remaining / 1000);
  const color = seconds <= 20 ? 'var(--sovereign-error)' : 'var(--sovereign-gold)';
  return (
    <div title={label} aria-label={`${label}: ${seconds}s`} style={{ position: 'relative', width: '40px', height: '40px', flexShrink: 0 }}>
      <svg width="40" height="40" viewBox="0 0 40 40" style={{ transform: 'rotate(-90deg)' }}>
        <circle cx="20" cy="20" r={radius} fill="none" stroke="var(--sovereign-border)" strokeWidth="3" />
        <circle cx="20" cy="20" r={radius} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round"
          strokeDasharray={circumference} strokeDashoffset={circumference * (1 - fraction)} style={{ transition: 'stroke-dashoffset 1s linear' }} />
      </svg>
      <span className="p4c-mono" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px', fontWeight: 700, color }}>
        {seconds}s
      </span>
    </div>
  );
};

export default WithdrawalPage;
