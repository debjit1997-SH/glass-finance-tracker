import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Calendar,
  ChevronLeft, ChevronRight, Database, Menu, Plus, RefreshCw, X,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { localDate } from '../../services/financeRules';
import { GlassModal } from '../ui/GlassModal';
import { FinanceBrand } from './GlassSidebar';
import { ThemeToggle } from './ThemeToggle';

interface GlassNavbarProps {
  plannerActive: boolean;
  onOpenNavigation: () => void;
  isNavigationOpen: boolean;
  onOpenBackup: () => void;
  onOpenAddExpense: () => void;
  onOpenAddIncome: () => void;
  onOpenAddTransfer: () => void;
}

const sheetLabels = {
  idle: 'Sync unverified',
  syncing: 'Syncing Sheets…',
  saving: 'Saving to Sheets…',
  synced: 'Up to date',
};

export function GlassNavbar({
  plannerActive, onOpenNavigation, isNavigationOpen, onOpenBackup,
  onOpenAddExpense, onOpenAddIncome, onOpenAddTransfer,
}: GlassNavbarProps) {
  const {
    selectedMonth, setSelectedMonth, prevMonth, nextMonth,
    isSaving, isSyncing, syncStatus, syncError, refreshAllFromDB, dismissSyncError,
  } = useFinance();
  const [showQuickMenu, setShowQuickMenu] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const quickMenuRef = useRef<HTMLDivElement>(null);
  const quickButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!showQuickMenu) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !quickMenuRef.current?.contains(event.target)) {
        setShowQuickMenu(false);
      }
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowQuickMenu(false);
        quickButtonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [showQuickMenu]);

  const [year, month] = selectedMonth.split('-').map(Number);
  const formattedMonth = new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const currentMonth = localDate().slice(0, 7);
  const sheetState = isSaving ? 'saving' : isSyncing ? 'syncing' : syncStatus;
  const entryActions = [
    { label: 'Record expense', icon: ArrowUpRight, onOpen: onOpenAddExpense },
    { label: 'Record income', icon: ArrowDownLeft, onOpen: onOpenAddIncome },
    { label: 'Internal transfer', icon: ArrowLeftRight, onOpen: onOpenAddTransfer },
  ];

  return (
    <>
      <header className="workspace-toolbar">
        <div className="workspace-mobile-brand">
          <button
            type="button"
            className="workspace-icon-button"
            onClick={onOpenNavigation}
            aria-label="Browse all pages"
            aria-expanded={isNavigationOpen}
            aria-controls={isNavigationOpen ? 'workspace-mobile-navigation' : undefined}
          >
            <Menu size={20} aria-hidden="true" />
          </button>
          <FinanceBrand />
        </div>

        <div className="workspace-period">
          <div className="workspace-month" role="group" aria-label="Reporting month">
            <button type="button" onClick={prevMonth} className="workspace-icon-button" aria-label="Previous month">
              <ChevronLeft size={17} aria-hidden="true" />
            </button>
            <label className="workspace-month-label">
              <Calendar size={15} aria-hidden="true" />
              <span>{formattedMonth}</span>
              <input
                type="month"
                value={selectedMonth}
                onChange={(event) => event.target.value && setSelectedMonth(event.target.value)}
                className="workspace-native-month"
                aria-label="Select month"
              />
            </label>
            <button type="button" onClick={nextMonth} className="workspace-icon-button" aria-label="Next month">
              <ChevronRight size={17} aria-hidden="true" />
            </button>
          </div>
          {selectedMonth !== currentMonth && (
            <button type="button" className="workspace-current-month" onClick={() => setSelectedMonth(currentMonth)}>
              Current
            </button>
          )}
        </div>

        <div className="workspace-actions">
          {!plannerActive && <div className="workspace-sync" data-state={sheetState}>
            {sheetState === 'error' ? (
              <button type="button" onClick={() => setShowHelpModal(true)} className="workspace-sync-error" aria-label="Sync needs attention">
                <AlertTriangle size={14} aria-hidden="true" />
                <span>Sync needs attention</span>
              </button>
            ) : (
              <span className="workspace-sync-label" role="status" aria-atomic="true">
                <span className="workspace-sync-dot" aria-hidden="true" />
                <span className="workspace-sync-text">
                  {sheetLabels[sheetState]}
                </span>
              </span>
            )}
            <button
              type="button"
              onClick={() => void refreshAllFromDB()}
              disabled={isSyncing || isSaving}
              className="workspace-icon-button"
              aria-label="Refresh from Google Sheets"
              title="Refresh from Google Sheets"
            >
              <RefreshCw size={16} aria-hidden="true" />
            </button>
          </div>}
          <ThemeToggle />
          <button type="button" onClick={onOpenBackup} className="workspace-icon-button workspace-backup" aria-label="Backup and restore" title="Backup and restore">
            <Database size={17} aria-hidden="true" />
          </button>
          {!plannerActive && <div ref={quickMenuRef} className="workspace-entry">
            <button
              ref={quickButtonRef}
              type="button"
              onClick={() => setShowQuickMenu(!showQuickMenu)}
              className="glass-btn-primary workspace-entry-trigger"
              aria-label="New entry"
              aria-expanded={showQuickMenu}
              aria-controls={showQuickMenu ? 'workspace-entry-actions' : undefined}
            >
              <Plus size={17} aria-hidden="true" />
              <span>New entry</span>
            </button>
            {showQuickMenu && (
              <div id="workspace-entry-actions" className="workspace-entry-actions">
                {entryActions.map(({ label, icon: Icon, onOpen }) => (
                  <button key={label} type="button" onClick={() => {
                    quickButtonRef.current?.focus();
                    setShowQuickMenu(false);
                    onOpen();
                  }}>
                    <Icon size={16} aria-hidden="true" />
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>}
        </div>
      </header>

      {!plannerActive && syncStatus === 'error' && syncError && (
        <div className="workspace-sync-notice" role="status">
          <AlertTriangle size={17} className="shrink-0" aria-hidden="true" />
          <div className="flex-1 min-w-0 break-words"><strong>Google Sheets sync</strong> {syncError}</div>
          <button type="button" className="workspace-current-month" onClick={() => setShowHelpModal(true)}>Details</button>
          <button type="button" className="workspace-current-month" onClick={() => void refreshAllFromDB()}>Retry</button>
          <button type="button" className="workspace-icon-button" onClick={dismissSyncError} aria-label="Dismiss sync notice"><X size={16} aria-hidden="true" /></button>
        </div>
      )}

      <GlassModal isOpen={showHelpModal} onClose={() => setShowHelpModal(false)} title="Sync status" subtitle="Your last confirmed records stay visible." maxWidth="lg">
        <div className="space-y-4 text-sm">
          <p>{syncError || 'Refresh to check your Google Sheets connection.'}</p>
          <p className="text-slate-400">If a save timed out, refresh and check the record before retrying.</p>
          <button type="button" onClick={() => {
            setShowHelpModal(false);
            void refreshAllFromDB();
          }} className="glass-btn-primary px-4 py-2 rounded-xl">Refresh records</button>
        </div>
      </GlassModal>
    </>
  );
}
