import { AuthGate } from './components/AuthGate';
import React, { useState } from 'react';
import { FinanceProvider, useFinance } from './context/FinanceContext';
import { GlassNavbar } from './components/layout/GlassNavbar';
import { AmbientBackdrop } from './components/layout/AmbientBackdrop';
import { artworkForTab, useAmbientArtwork } from './components/layout/useAmbientArtwork';
import { GlassSidebar, NavTab } from './components/layout/GlassSidebar';

// Pages
const AccountAdjustmentPage = React.lazy(() =>
  import('./pages/AccountAdjustmentPage').then((module) => ({
    default: module.AccountAdjustmentPage,
  }))
);
const DashboardPage = React.lazy(() =>
  import('./pages/DashboardPage').then((module) => ({
    default: module.DashboardPage,
  }))
);
const AccountsPage = React.lazy(() =>
  import('./pages/AccountsPage').then((module) => ({
    default: module.AccountsPage,
  }))
);
const IncomePage = React.lazy(() =>
  import('./pages/IncomePage').then((module) => ({
    default: module.IncomePage,
  }))
);
const ExpensesPage = React.lazy(() =>
  import('./pages/ExpensesPage').then((module) => ({
    default: module.ExpensesPage,
  }))
);
const BudgetVsActualPage = React.lazy(() =>
  import('./pages/BudgetVsActualPage').then((module) => ({
    default: module.BudgetVsActualPage,
  }))
);
const EmiTrackerPage = React.lazy(() =>
  import('./pages/EmiTrackerPage').then((module) => ({
    default: module.EmiTrackerPage,
  }))
);
const TransfersPage = React.lazy(() =>
  import('./pages/TransfersPage').then((module) => ({
    default: module.TransfersPage,
  }))
);
const CreditCardPage = React.lazy(() =>
  import('./pages/CreditCardPage').then((module) => ({
    default: module.CreditCardPage,
  }))
);
const SavingsGoalsPage = React.lazy(() =>
  import('./pages/SavingsGoalsPage').then((module) => ({
    default: module.SavingsGoalsPage,
  }))
);
const NetWorthPage = React.lazy(() =>
  import('./pages/NetWorthPage').then((module) => ({
    default: module.NetWorthPage,
  }))
);
const RecurringBillsPage = React.lazy(() =>
  import('./pages/RecurringBillsPage').then((module) => ({
    default: module.RecurringBillsPage,
  }))
);
const TaxSaverPage = React.lazy(() =>
  import('./pages/TaxSaverPage').then((module) => ({
    default: module.TaxSaverPage,
  }))
);
const FlowPlannerPage = React.lazy(() =>
  import('./pages/FlowPlannerPage').then((module) => ({
    default: module.FlowPlannerPage,
  }))
);
const CashflowRunwayPage = React.lazy(() =>
  import('./pages/CashflowRunwayPage').then((module) => ({
    default: module.CashflowRunwayPage,
  }))
);

// Modals
import { AddExpenseModal } from './components/modals/AddExpenseModal';
import { AddIncomeModal } from './components/modals/AddIncomeModal';
import { AddTransferModal } from './components/modals/AddTransferModal';
import { AddEmiModal } from './components/modals/AddEmiModal';
import { AddAccountModal } from './components/modals/AddAccountModal';
import { AddGoalModal } from './components/modals/AddGoalModal';
import { AddCreditCardModal } from './components/modals/AddCreditCardModal';
import { AddRecurringBillModal } from './components/modals/AddRecurringBillModal';
import { AddTaxSavingModal } from './components/modals/AddTaxSavingModal';
import { BackupModal } from './components/modals/BackupModal';

function MainApp({ onSignOut }: { onSignOut: () => Promise<void> }) {
  const { loadPageData } = useFinance();
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const activeArtwork = artworkForTab(activeTab);
  const ambientStyle = useAmbientArtwork(activeArtwork);

  React.useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeTab]);

  // Lazy load sheet data only when the user navigates to a tab
  React.useEffect(() => {
    loadPageData(activeTab);
  }, [activeTab, loadPageData]);

  // Modals state
  const [isBackupOpen, setIsBackupOpen] = useState(false);
  const [isAddExpenseOpen, setIsAddExpenseOpen] = useState(false);
  const [isAddIncomeOpen, setIsAddIncomeOpen] = useState(false);
  const [isAddTransferOpen, setIsAddTransferOpen] = useState(false);
  const [isAddEmiOpen, setIsAddEmiOpen] = useState(false);
  const [isAddAccountOpen, setIsAddAccountOpen] = useState(false);
  const [isAddGoalOpen, setIsAddGoalOpen] = useState(false);
  const [isAddCardOpen, setIsAddCardOpen] = useState(false);
  const [isAddRecurringOpen, setIsAddRecurringOpen] = useState(false);
  const [isAddTaxOpen, setIsAddTaxOpen] = useState(false);

  const renderActivePage = () => {
    switch (activeTab) {
      case 'dashboard':
        return (
          <DashboardPage
            onNavigate={setActiveTab}
            onOpenExpense={() => setIsAddExpenseOpen(true)}
            onOpenIncome={() => setIsAddIncomeOpen(true)}
            onOpenTransfer={() => setIsAddTransferOpen(true)}
          />
        );
      case 'accounts':
        return (
          <AccountsPage
            onOpenAddAccount={() => setIsAddAccountOpen(true)}
            onOpenTransfer={() => setIsAddTransferOpen(true)}
          />
        );
      case 'account-adjustment':
        return <AccountAdjustmentPage />;
      case 'income':
        return <IncomePage onOpenAddIncome={() => setIsAddIncomeOpen(true)} />;
      case 'expenses':
        return (
          <ExpensesPage onOpenAddExpense={() => setIsAddExpenseOpen(true)} />
        );
      case 'budget':
        return <BudgetVsActualPage />;
      case 'emi':
        return <EmiTrackerPage onOpenAddEmi={() => setIsAddEmiOpen(true)} />;
      case 'transfers':
        return (
          <TransfersPage onOpenAddTransfer={() => setIsAddTransferOpen(true)} />
        );
      case 'credit-cards':
        return <CreditCardPage onOpenAddCard={() => setIsAddCardOpen(true)} />;
      case 'savings-goals':
        return (
          <SavingsGoalsPage onOpenAddGoal={() => setIsAddGoalOpen(true)} />
        );
      case 'net-worth':
        return <NetWorthPage />;
      case 'recurring-bills':
        return (
          <RecurringBillsPage
            onOpenAddRecurring={() => setIsAddRecurringOpen(true)}
          />
        );
      case 'tax-saver':
        return <TaxSaverPage onOpenAddTax={() => setIsAddTaxOpen(true)} />;
      case 'flow-planner':
        return <FlowPlannerPage />;
      case 'runway':
        return <CashflowRunwayPage />;
      default:
        return (
          <DashboardPage
            onNavigate={setActiveTab}
            onOpenExpense={() => setIsAddExpenseOpen(true)}
            onOpenIncome={() => setIsAddIncomeOpen(true)}
            onOpenTransfer={() => setIsAddTransferOpen(true)}
          />
        );
    }
  };

  return (
    <div className="app-shell workspace-shell" style={ambientStyle}>
      <AmbientBackdrop activeArtwork={activeArtwork} />
      <a href="#workspace-content" className="workspace-skip-link">Skip to content</a>
      <div className="workspace-layout">
        <GlassSidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          isOpenMobile={isMobileNavOpen}
          setIsOpenMobile={setIsMobileNavOpen}
          onSignOut={onSignOut}
        />
        <div className="workspace-surface">
          <GlassNavbar
            plannerActive={activeTab === 'flow-planner'}
            onOpenNavigation={() => setIsMobileNavOpen(true)}
            isNavigationOpen={isMobileNavOpen}
            onOpenBackup={() => setIsBackupOpen(true)}
            onOpenAddExpense={() => setIsAddExpenseOpen(true)}
            onOpenAddIncome={() => setIsAddIncomeOpen(true)}
            onOpenAddTransfer={() => setIsAddTransferOpen(true)}
          />
          <main id="workspace-content" className="workspace-content" tabIndex={-1}>
            {import.meta.env.VITE_ENABLE_UPGRADE_WRITES !== 'true' && (
              <div role="status" className="workspace-read-only">
                <span className="workspace-read-only-dot" aria-hidden="true" />
                <span><strong>Read-only preview</strong> · Saving requires a verified Apps Script and Sheet backup.</span>
              </div>
            )}
            <React.Suspense fallback={<div className="glass-panel rounded-2xl p-8 text-sm" role="status">Loading page…</div>}>
              <div key={activeTab} className="workspace-page">
                {renderActivePage()}
              </div>
            </React.Suspense>
          </main>
        </div>
      </div>

      {/* All Application Modals */}
      <BackupModal
        isOpen={isBackupOpen}
        onClose={() => setIsBackupOpen(false)}
      />
      <AddExpenseModal
        isOpen={isAddExpenseOpen}
        onClose={() => setIsAddExpenseOpen(false)}
      />
      <AddIncomeModal
        isOpen={isAddIncomeOpen}
        onClose={() => setIsAddIncomeOpen(false)}
      />
      <AddTransferModal
        isOpen={isAddTransferOpen}
        onClose={() => setIsAddTransferOpen(false)}
      />
      <AddEmiModal
        isOpen={isAddEmiOpen}
        onClose={() => setIsAddEmiOpen(false)}
      />
      <AddAccountModal
        isOpen={isAddAccountOpen}
        onClose={() => setIsAddAccountOpen(false)}
      />
      <AddGoalModal
        isOpen={isAddGoalOpen}
        onClose={() => setIsAddGoalOpen(false)}
      />
      <AddCreditCardModal
        isOpen={isAddCardOpen}
        onClose={() => setIsAddCardOpen(false)}
      />
      <AddRecurringBillModal
        isOpen={isAddRecurringOpen}
        onClose={() => setIsAddRecurringOpen(false)}
      />
      <AddTaxSavingModal
        isOpen={isAddTaxOpen}
        onClose={() => setIsAddTaxOpen(false)}
      />
    </div>
  );
}

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[React ErrorBoundary caught error]:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#070913] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full p-6 rounded-2xl bg-slate-900/80 border border-white/10 backdrop-blur-xl shadow-2xl text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-rose-500/20 text-rose-400 mx-auto flex items-center justify-center font-bold text-xl border border-rose-500/30">
              !
            </div>
            <h2 className="text-lg font-bold">Something went wrong</h2>
            <p className="text-xs text-slate-400">
              {this.state.error?.message ||
                'An unexpected rendering error occurred.'}
            </p>
            <button
              onClick={() => {
                this.setState({ hasError: false, error: null });
                window.location.reload();
              }}
              className="glass-btn-primary px-4 py-2 rounded-xl text-xs font-semibold"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthGate>
        {(onSignOut) => (
          <FinanceProvider>
            <MainApp onSignOut={onSignOut} />
          </FinanceProvider>
        )}
      </AuthGate>
    </ErrorBoundary>
  );
}
