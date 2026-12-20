import { createContext, useContext } from 'react';
import type { SpaceManager } from './spaces';
interface SpaceNavigation {
  manager: SpaceManager;
  currentId: string;
  busy: boolean;
  switchSpace(id: string): Promise<void>;
  createSpace(name: string): Promise<void>;
  removeSpace(id: string): Promise<void>;
}
export const SpaceNavigationContext = createContext<SpaceNavigation | null>(null);
export const useSpaceNavigation = () => useContext(SpaceNavigationContext);
