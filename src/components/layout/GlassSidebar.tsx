import { useLayoutEffect, useRef } from 'react';
import {
  ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, BadgePercent,
  Calculator, CalendarDays, CalendarRange, CreditCard, LayoutDashboard, LogOut, PieChart, Repeat,
  Target, TrendingUp, Wallet, X, type LucideIcon,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';

export type NavTab =
  | 'dashboard' | 'accounts' | 'account-adjustment' | 'income' | 'expenses'
  | 'budget' | 'emi' | 'transfers' | 'credit-cards' | 'savings-goals'
  | 'net-worth' | 'recurring-bills' | 'tax-saver' | 'runway' | 'flow-planner';

const navigation: { label: string; items: { id: NavTab; label: string; icon: LucideIcon }[] }[] = [
  {
    label: 'Workspace',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'accounts', label: 'Accounts', icon: Wallet },
      { id: 'income', label: 'Income Log', icon: ArrowDownLeft },
      { id: 'expenses', label: 'Expenses', icon: ArrowUpRight },
      { id: 'transfers', label: 'Transfers', icon: ArrowLeftRight },
      { id: 'account-adjustment', label: 'Account adjustment', icon: ArrowRight },
    ],
  },
  {
    label: 'Manage',
    items: [
      { id: 'budget', label: 'Budget vs Actual', icon: PieChart },
      { id: 'emi', label: 'EMI & Payoff', icon: Calculator },
      { id: 'credit-cards', label: 'Credit Cards', icon: CreditCard },
      { id: 'recurring-bills', label: 'Recurring & templates', icon: Repeat },
    ],
  },
  {
    label: 'Plan',
    items: [
      { id: 'flow-planner', label: 'Flow Planner', icon: CalendarRange },
      { id: 'savings-goals', label: 'Savings Goals', icon: Target },
      { id: 'net-worth', label: 'Net Worth', icon: TrendingUp },
      { id: 'tax-saver', label: '80C / 80D Tax', icon: BadgePercent },
      { id: 'runway', label: 'Runway Calendar', icon: CalendarDays },
    ],
  },
];

interface GlassSidebarProps {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  isOpenMobile: boolean;
  setIsOpenMobile: (open: boolean) => void;
  onSignOut: () => Promise<void>;
}

export function FinanceBrand() {
  return (
    <div className="finance-brand">
      <span className="finance-brand-mark" aria-hidden="true"><TrendingUp size={21} strokeWidth={2.2} /></span>
      <span className="finance-brand-name">AuraFinance</span>
    </div>
  );
}

export function GlassSidebar({ activeTab, setActiveTab, isOpenMobile, setIsOpenMobile, onSignOut }: GlassSidebarProps) {
  const { dueSoonItems } = useFinance();
  const drawer = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = drawer.current;
    if (!isOpenMobile || !dialog) return;
    dialog.showModal();
    const desktop = window.matchMedia('(min-width: 1024px)');
    const closeOnDesktop = () => {
      if (desktop.matches) setIsOpenMobile(false);
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => {
      desktop.removeEventListener('change', closeOnDesktop);
      dialog.close();
    };
  }, [isOpenMobile, setIsOpenMobile]);

  const nav = (
    <nav className="workspace-navigation" aria-label="Finance workspace">
      {navigation.map(({ label, items }) => (
        <div className="workspace-nav-group" key={label}>
          <p className="workspace-nav-label">{label}</p>
          {items.map(({ id, label: name, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className="workspace-nav-link"
              aria-current={activeTab === id ? 'page' : undefined}
              onClick={() => {
                setActiveTab(id);
                setIsOpenMobile(false);
              }}
            >
              <Icon className="size-[17px] shrink-0" aria-hidden="true" />
              <span>{name}</span>
              {id === 'dashboard' && dueSoonItems.length > 0 && (
                <span className="workspace-nav-count" aria-hidden="true">
                  {dueSoonItems.length}
                </span>
              )}
            </button>
          ))}
        </div>
      ))}
    </nav>
  );

  const signOut = (
    <div className="workspace-sidebar-footer">
      <button type="button" className="workspace-nav-link w-full" onClick={() => void onSignOut()}>
        <LogOut size={17} aria-hidden="true" />
        <span>Sign out</span>
      </button>
    </div>
  );

  return (
    <>
      <aside className="workspace-sidebar" aria-label="Sidebar">
        <FinanceBrand />
        {nav}
        {signOut}
      </aside>
      {isOpenMobile && (
        <dialog
          ref={drawer}
          id="workspace-mobile-navigation"
          className="workspace-drawer"
          aria-label="Browse all pages"
          onCancel={(event) => {
            event.preventDefault();
            setIsOpenMobile(false);
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              const bounds = event.currentTarget.getBoundingClientRect();
              if (event.clientX > bounds.right) setIsOpenMobile(false);
            }
          }}
        >
          <div className="workspace-drawer-heading">
            <FinanceBrand />
            <button type="button" className="workspace-icon-button" aria-label="Close navigation" onClick={() => setIsOpenMobile(false)}>
              <X size={19} aria-hidden="true" />
            </button>
          </div>
          {nav}
          {signOut}
        </dialog>
      )}
    </>
  );
}
