import React, { useEffect, useRef, useState } from 'react';
import { IonAlert, IonInput, IonIcon, IonSpinner } from '@ionic/react';
import { useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { alertCircleOutline, checkmarkCircle, checkmarkOutline, closeCircleOutline, copyOutline, hourglassOutline, timeOutline, warningOutline } from 'ionicons/icons';
import { paymentsApi } from '../../data/network/PaymentsApi';
import type { PaymentNetwork, PaymentOrder } from '../../data/network/PaymentsApi';
import { getUserAccount } from '../../data/auth/AuthSessionStore';
import { formatApiMessageForDisplay } from '../../i18n/ApiMessageDisplay';
import { useT } from '../../i18n/translations';
import { useDashboardStore } from '../../store/dashboardStore';
import { SovereignPrimaryButton, SovereignSecondaryButton } from '../../ui/components/SovereignButton';
import {
  approxCredit, approxFee, BalanceHero, cheapestNetwork, failedStatuses, fieldInputStyle, formatUsdt, isValidAmount, Label, NetworkPicker, suggestedDepositAmounts, Notice, OrderHeader,
  PaymentsLayout, Receipt, requestKey, Steps, success, terminal, useOrderPolling,
} from './PaymentUi';
import type { Balance } from './PaymentUi';


/** 0 = waiting for payment, 1 = confirming on chain, 3 = credited (all stages done). */
function progressStep(status: string): number {
  if (status === 'confirmed') return 3;
  if (status === 'confirming') return 1;
  return 0;
}

const DepositPage: React.FC = () => {
  const t = useT();
  const navigate = useNavigate();
  const { refreshAccount } = useDashboardStore();
  const storageKey = `p4c:payment:${getUserAccount()?.id ?? ''}:deposit`;
  const [networks, setNetworks] = useState<PaymentNetwork[] | null>(null);
  const [network, setNetwork] = useState('');
  const [amount, setAmount] = useState('');
  const [balance, setBalance] = useState<Balance | null>(null);
  const [order, setOrder] = useState<PaymentOrder | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [depositLimit, setDepositLimit] = useState<string | null>(null);
  const orderRef = useRef(order);
  orderRef.current = order;

  useEffect(() => () => {
    // Keep a confirmed receipt visible while the user is on this page, but do
    // not restore it when they leave and later start a new deposit.
    if (orderRef.current?.status === 'confirmed') {
      sessionStorage.removeItem(`${storageKey}:order`);
      sessionStorage.removeItem(`${storageKey}:request`);
    }
  }, [storageKey]);

  useEffect(() => {
    let active = true;
    // Informational only: without it the form still works and the API still enforces the limit.
    paymentsApi.limits().then(limits => { if (active) setDepositLimit(limits.depositLimit24h); }).catch(() => {});
    (async () => {
      try {
        const [funds, all] = await Promise.all([paymentsApi.balance(), paymentsApi.networks()]);
        // Payout-only networks (the Polygon payout wallet) cannot receive player deposits.
        const rows = all.filter(n => n.depositable !== false);
        if (!active) return;
        setBalance(funds); setNetworks(rows); setNetwork(cheapestNetwork(rows, '') ?? rows[0]?.network ?? '');
        const id = sessionStorage.getItem(`${storageKey}:order`);
        if (id) {
          const current = await paymentsApi.order(id);
          if (!active) return;
          // A cancelled deposit is over for the player: open a fresh form instead of the old order.
          if (current.status === 'cancelled') {
            sessionStorage.removeItem(`${storageKey}:order`); sessionStorage.removeItem(`${storageKey}:request`);
          } else setOrder(current);
        }
      } catch (e) {
        if (active) { setNetworks(current => current ?? []); setError(formatApiMessageForDisplay((e as Error).message)); }
      }
    })();
    return () => { active = false; };
  }, [storageKey]);

  useOrderPolling(order, (next, funds) => {
    setOrder(next); setBalance(funds);
    if (next.status === 'confirmed') refreshAccount();
  });

  const validAmount = isValidAmount(amount);
  const minimum = networks?.find(n => n.network === network)?.minDeposit;
  const belowMinimum = (value: string) => !!minimum && isValidAmount(value) && Number(value) < Number(minimum);
  const quickAmounts = suggestedDepositAmounts(minimum);

  const createDeposit = async () => {
    setLoading(true); setError('');
    try {
      const next = await paymentsApi.deposit(requestKey(storageKey, { network, amount }), network, amount);
      setOrder(next); sessionStorage.setItem(`${storageKey}:order`, next.id);
    } catch (e) {
      setError(formatApiMessageForDisplay((e as Error).message));
    } finally { setLoading(false); }
  };

  const reset = () => {
    sessionStorage.removeItem(`${storageKey}:order`); sessionStorage.removeItem(`${storageKey}:request`);
    setOrder(null); setAmount(''); setError('');
  };

  const cancelDeposit = async () => {
    if (!order) return;
    setLoading(true); setError('');
    try {
      await paymentsApi.cancelDeposit(order.id);
      reset();
    } catch (e) {
      setError(formatApiMessageForDisplay((e as Error).message));
      // A payment may have arrived meanwhile: show the order as it is now.
      paymentsApi.order(order.id).then(setOrder).catch(() => {});
    } finally { setLoading(false); }
  };

  return (
    <PaymentsLayout title={t('add_funds_title')}>
      <BalanceHero balance={balance} direction="deposit" network={order?.network ?? network} />

      {error && <Notice icon={alertCircleOutline} tone="error" role="alert"><p>{error}</p></Notice>}

      {!order ? (
        <div className="p4c-card">
          <p className="p4c-card-title">{t('recharge_intent_amount_title')}</p>
          <NetworkPicker networks={networks} value={network} disabled={loading} feeAmount={amount} showMinimum onChange={setNetwork} />

          <Label>{t('deposit_amount_label')}</Label>
          <div className={`p4c-field${amount && !validAmount ? ' p4c-field--error' : ''}`}>
            <IonInput aria-label={t('deposit_amount_label')} inputmode="decimal" placeholder="0.00" value={amount} disabled={loading}
              onIonInput={e => setAmount(String(e.detail.value ?? '').trim())} style={{ ...fieldInputStyle, fontSize: '18px', fontWeight: 700 }} className="p4c-mono" />
            <span className="p4c-field-suffix">USDT</span>
          </div>
          <div className="p4c-chips">
            {quickAmounts.map(value => (
              <button key={value} type="button" className="p4c-chip" aria-pressed={amount === value} disabled={loading || belowMinimum(value)} onClick={() => setAmount(value)}>
                {value}
              </button>
            ))}
          </div>
          {amount && !validAmount
            ? <p className="p4c-hint p4c-hint--error">{t('recharge_error_amount_invalid')}</p>
            : belowMinimum(amount)
              ? <p className="p4c-hint p4c-hint--error">{t('deposit_below_network_minimum').replace('%s', network).replace('%s', formatUsdt(minimum))}</p>
              : <p className="p4c-hint">{depositLimit ? t('deposit_daily_limit_hint').replace('%s', formatUsdt(depositLimit)) : ''}</p>}

          <SovereignPrimaryButton onClick={createDeposit} loading={loading} disabled={!validAmount || !network || belowMinimum(amount)}>
            {t('deposit_create_button')}
          </SovereignPrimaryButton>
        </div>
      ) : (
        <DepositOrderCard order={order} cancelling={loading} onCancel={cancelDeposit} onNew={reset} onHome={() => navigate('/dashboard')} />
      )}
    </PaymentsLayout>
  );
};

/** Fee implied by the provider quote: what the user sends minus what is expected to settle. */
const quotedFee = (order: PaymentOrder) => Math.max(0, Number(order.payAmount ?? order.amount) - Number(order.expectedCredit));

/** Statuses in which nothing has been paid yet, so the player may still cancel (mirrors the API). */
const cancellable = new Set(['created', 'waiting']);

const DepositOrderCard: React.FC<{ order: PaymentOrder; cancelling: boolean; onCancel: () => void; onNew: () => void; onHome: () => void }> = ({ order, cancelling, onCancel, onNew, onHome }) => {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const isFailed = failedStatuses.has(order.status);
  const isConfirmed = order.status === 'confirmed';
  const credited = formatUsdt(order.credited ?? order.amount);
  const label = t(`deposit_status_${order.status === 'verification_delivery_failed' ? 'failed' : order.status}`);
  const color = isConfirmed ? success : isFailed ? 'var(--sovereign-error)' : 'var(--sovereign-gold)';
  const icon = isConfirmed ? checkmarkCircle : isFailed ? closeCircleOutline : order.status === 'confirming' ? hourglassOutline : timeOutline;

  const copyAddress = async () => {
    if (!order.address) return;
    try {
      await navigator.clipboard.writeText(order.address);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard not available */ }
  };

  return (
    <div className="p4c-card">
      <OrderHeader order={order} label={label} icon={icon} color={color} />
      {!isFailed && <Steps step={progressStep(order.status)} labels={[t('deposit_step_payment'), t('deposit_step_confirming'), t('deposit_step_credited')]} />}

      {isConfirmed ? (
        <div className="p4c-result">
          <p className="p4c-result-amount p4c-mono" style={{ color: success }}>+{credited} USDT</p>
          <p className="p4c-result-text">{t('deposit_credited_text').replace('%s', credited)}</p>
          {order.underpaid && <p className="p4c-hint" style={{ marginBottom: 0 }}>{t('deposit_underpaid_note')}</p>}
        </div>
      ) : isFailed ? (
        <p style={{ color: 'var(--sovereign-text)', fontSize: '13px', lineHeight: 1.6, margin: '0 0 20px' }}>
          {order.reviewReason === 'provider_rejected' ? t('deposit_provider_rejected') : t('deposit_failed_text')}
        </p>
      ) : !order.address ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', padding: '28px 0' }}>
          <IonSpinner name="crescent" style={{ color: 'var(--sovereign-gold)' }} />
          <span style={{ color: 'var(--sovereign-text-muted)', fontSize: '14px' }}>{t('deposit_preparing_address')}</span>
        </div>
      ) : (
        <>
          <Label>{t('recharge_intent_exact_amount_title')}</Label>
          <div className="p4c-amount-box p4c-mono">{formatUsdt(order.payAmount ?? order.amount)} <small>USDT</small></div>
          {order.expectedCredit && (
            <Receipt rows={[
              [t('deposit_expected_fee'), <span className="p4c-mono">{approxFee(quotedFee(order))} USDT</span>],
              [t('deposit_expected_credit'), <span className="p4c-mono">{approxCredit(order.expectedCredit)} USDT</span>, true],
            ]} />
          )}

          <div className="p4c-qr"><div><QRCodeSVG value={order.address} size={176} /></div></div>

          <Label>{t('deposit_address')}</Label>
          <button type="button" className="p4c-address p4c-mono" onClick={copyAddress} aria-label={t('copy_to_clipboard')}>
            <span>{order.address}</span>
            <IonIcon icon={copied ? checkmarkOutline : copyOutline} style={copied ? { color: success } : undefined} />
          </button>
          <p className="p4c-hint" style={{ color: copied ? success : undefined }}>{copied ? t('copied_to_clipboard') : ''}</p>

          <Notice icon={warningOutline} tone="warning"><p>{t('deposit_only_usdt_warning').replace('%s', order.network)}</p></Notice>
          <p className="p4c-hint" style={{ margin: 0 }}>{t('deposit_net_credit_note')}</p>
        </>
      )}

      {order.status === 'uncertain' && <p className="p4c-hint" style={{ marginBottom: 0 }}>{t('deposit_uncertain_note')}</p>}

      {cancellable.has(order.status) && (
        <div className="p4c-actions">
          <SovereignSecondaryButton onClick={() => setConfirmCancel(true)} loading={cancelling}>{t('deposit_cancel_button')}</SovereignSecondaryButton>
        </div>
      )}
      <IonAlert
        isOpen={confirmCancel}
        onDidDismiss={() => setConfirmCancel(false)}
        header={t('deposit_cancel_confirm_title')}
        message={t('deposit_cancel_confirm_text')}
        buttons={[
          { text: t('deposit_cancel_keep'), role: 'cancel' },
          { text: t('deposit_cancel_button'), role: 'destructive', handler: onCancel },
        ]}
        cssClass="sovereign-alert"
      />

      {terminal.has(order.status) && (
        <div className="p4c-actions">
          <SovereignPrimaryButton onClick={onNew}>{t('deposit_new_button')}</SovereignPrimaryButton>
          {isConfirmed && <SovereignSecondaryButton onClick={onHome}>{t('deposit_back_home')}</SovereignSecondaryButton>}
        </div>
      )}
    </div>
  );
};

export default DepositPage;
