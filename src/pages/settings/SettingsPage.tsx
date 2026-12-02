import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  IonPage,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonButtons,
  IonSelect,
  IonSelectOption,
  IonText,
  IonIcon,
  IonAlert,
} from '@ionic/react';
import {
  chevronDownOutline,
  chevronUpOutline,
  globeOutline,
} from 'ionicons/icons';
import {
  getLanguage,
  saveLanguage,
} from '../../data/auth/AuthSessionStore';
import { SovereignPrimaryButton } from '../../ui/components/SovereignButton';
import '../../ui/theme/variables.css';
import { useT } from '../../i18n/translations';
import { useLanguageStore } from '../../i18n/languageStore';
import { AppBackButton } from '../../navigation/AppBackButton';

const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'it', label: 'Italiano' },
  { code: 'pt', label: 'Português' },
];

const SettingsPage: React.FC = () => {
  const t = useT();
  const { setLang } = useLanguageStore();

  const [language, setLanguage] = useState(getLanguage());

  const [languageExpanded, setLanguageExpanded] = useState(false);
  const [alertOpen, setAlertOpen] = useState(false);
  const [alertMessage, setAlertMessage] = useState('');

  const handleSaveLanguage = () => {
    saveLanguage(language);
    setLang(language);
    setAlertMessage(t('language_updated'));
    setAlertOpen(true);
  };

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <AppBackButton to="/dashboard" />
          </IonButtons>
          <IonTitle style={{ color: 'var(--sovereign-text)', fontWeight: '700' }}>
            {t('settings_title')}
          </IonTitle>
        </IonToolbar>
      </IonHeader>

      <IonContent style={{ '--background': 'transparent' } as React.CSSProperties}>
        <div
          style={{
            padding: '24px 20px',
            maxWidth: '480px',
            margin: '0 auto',
            animation: 'fadeInUp 0.5s ease',
          }}
        >
          {/* ── Language Section ── */}
          <CollapsibleCard
            icon={globeOutline}
            title={t('label_language')}
            expanded={languageExpanded}
            onToggle={() => setLanguageExpanded((v) => !v)}
          >
            <FieldGroup label={t('label_language')}>
              <IonSelect
                value={language}
                onIonChange={(e) => setLanguage(e.detail.value)}
                interface="action-sheet"
                style={selectStyle as React.CSSProperties}
              >
                {LANGUAGES.map((l) => (
                  <IonSelectOption key={l.code} value={l.code}>
                    {l.label}
                  </IonSelectOption>
                ))}
              </IonSelect>
            </FieldGroup>

            <SovereignPrimaryButton onClick={handleSaveLanguage} expand="block">
              {t('save_language')}
            </SovereignPrimaryButton>
          </CollapsibleCard>

          {/* ── App Info Footer ── */}
          <div style={{ textAlign: 'center', padding: '20px' }}>
            <IonText>
              <p
                style={{
                  color: 'var(--sovereign-text-muted)',
                  fontSize: '12px',
                  margin: 0,
                  lineHeight: '1.8',
                }}
              >
                {t('label_version')} v{__APP_FULL_VERSION__}
                <br />
                <Link to="/terms" style={linkStyle}>
                  Terms &amp; Conditions
                </Link>
                {' · '}
                <Link to="/privacy" style={linkStyle}>
                  Privacy Policy
                </Link>
                {' · '}
                <Link to="/data-treatment" style={linkStyle}>
                  Data Processing
                </Link>
                <br />
                <Link to="/contact-us" style={linkStyle}>
                  {t('contact_us_title')}
                </Link>
              </p>
            </IonText>
          </div>

          <div style={{ height: '40px' }} />
        </div>

        {/* AlertDialog — mirrors Android pattern */}
        <IonAlert
          isOpen={alertOpen}
          onDidDismiss={() => setAlertOpen(false)}
          header={t('information')}
          message={alertMessage}
          buttons={[t('ok')]}
          cssClass="sovereign-alert"
        />
      </IonContent>

    </IonPage>
  );
};

/* ── Collapsible Card ── */

interface CollapsibleCardProps {
  icon: string;
  title: string;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

const CollapsibleCard: React.FC<CollapsibleCardProps> = ({
  icon,
  title,
  expanded,
  onToggle,
  children,
}) => (
  <div style={{ marginBottom: '20px' }}>
    <div
      onClick={onToggle}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        cursor: 'pointer',
        background: 'var(--sovereign-surface)',
        border: '1px solid var(--sovereign-border)',
        borderRadius: expanded ? '16px 16px 0 0' : '16px',
        padding: '16px 20px',
        transition: 'border-radius 0.2s ease',
        userSelect: 'none',
      }}
    >
      <div
        style={{
          width: '36px',
          height: '36px',
          borderRadius: '10px',
          background: 'rgba(201,168,76,0.15)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <IonIcon icon={icon} style={{ color: 'var(--sovereign-gold)', fontSize: '20px' }} />
      </div>
      <IonText style={{ flex: 1 }}>
        <h3
          style={{
            color: 'var(--sovereign-text)',
            fontWeight: '700',
            fontSize: '16px',
            margin: 0,
          }}
        >
          {title}
        </h3>
      </IonText>
      <IonIcon
        icon={expanded ? chevronUpOutline : chevronDownOutline}
        style={{ color: 'var(--sovereign-text)', fontSize: '20px', flexShrink: 0 }}
      />
    </div>

    <div
      style={{
        maxHeight: expanded ? '800px' : '0',
        overflow: 'hidden',
        transition: 'max-height 0.35s ease',
      }}
    >
      <div
        style={{
          background: 'var(--sovereign-surface)',
          border: '1px solid var(--sovereign-border)',
          borderTop: 'none',
          borderRadius: '0 0 16px 16px',
          padding: '20px',
        }}
      >
        {children}
      </div>
    </div>
  </div>
);

/* ── Field Group ── */

const FieldGroup: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  <div style={{ marginBottom: '16px' }}>
    <IonText>
      <label
        style={{
          color: 'var(--sovereign-text-muted)',
          fontSize: '11px',
          fontWeight: '700',
          letterSpacing: '1px',
          display: 'block',
          marginBottom: '8px',
          textTransform: 'uppercase',
        }}
      >
        {label}
      </label>
    </IonText>
    {children}
  </div>
);

/* ── Styles ── */

const selectStyle = {
  '--background': 'transparent',
  '--color': 'var(--sovereign-text)',
  border: '1px solid var(--sovereign-border)',
  borderRadius: '10px',
  padding: '12px 14px',
  width: '100%',
};

const linkStyle: React.CSSProperties = {
  color: 'var(--sovereign-gold)',
  textDecoration: 'none',
};

export default SettingsPage;
