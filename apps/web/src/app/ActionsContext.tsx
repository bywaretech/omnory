import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { type Actions, createActions } from './actions';
import { useServices } from './services';

const ActionsContext = createContext<Actions | null>(null);

export function ActionsProvider({ children }: { children: ReactNode }) {
  const services = useServices();
  const actions = useMemo(() => createActions(services), [services]);
  return <ActionsContext.Provider value={actions}>{children}</ActionsContext.Provider>;
}

export function useActions(): Actions {
  const actions = useContext(ActionsContext);
  if (!actions) throw new Error('actions missing');
  return actions;
}
