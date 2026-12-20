import type { ComponentType } from 'react';
import type { AppProps } from '../shell/app-props';
import { AutomationApp } from './automation/automation.app';
import { CalculatorApp } from './calculator/calculator.app';
import { CodeStudioApp } from './code-studio/code-studio.app';
import { ConverterApp } from './converter/converter.app';
import { FormApp } from './form/form.app';
import { LiveApp } from './live/live.app';
import { SheetsApp } from './sheets/sheets.app';
import { TrackerApp } from './tracker/tracker.app';

export const APPS: Record<string, ComponentType<AppProps>> = {
  automation: AutomationApp,
  calculator: CalculatorApp,
  'code-studio': CodeStudioApp,
  converter: ConverterApp,
  form: FormApp,
  live: LiveApp,
  sheets: SheetsApp,
  tracker: TrackerApp,
};
