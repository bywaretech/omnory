import { lazy, Suspense } from 'react';
import { useUi } from '../state/ui';

const SharingDialog = lazy(() => import('../features/sharing/SharingDialog'));
const AcceptShareDialog = lazy(() => import('../features/sharing/AcceptShareDialog'));

const loadSearch = () => import('../features/search/SearchDialog');
const loadPalette = () => import('../features/commands/CommandPalette');
const loadExport = () => import('../features/export/ExportDialog');
export const preloadDialogs = () =>
  Promise.all([loadSearch(), loadPalette(), loadExport()]).then(() => undefined);
const SearchDialog = lazy(loadSearch);
const CommandPalette = lazy(loadPalette);
const ExportDialog = lazy(loadExport);
const SettingsDialog = lazy(() => import('../features/settings/SettingsDialog'));
const ShortcutsDialog = lazy(() => import('../features/settings/ShortcutsDialog'));
const TransformDialog = lazy(() => import('../features/transform/TransformDialog'));
const ReferenceDialog = lazy(() => import('../features/references/ReferenceDialog'));
const FocusEditor = lazy(() => import('../features/views/FocusEditor'));
const ProtectDialog = lazy(() => import('../features/settings/ProtectDialog'));
const CropDialog = lazy(() => import('../features/blocks/CropDialog'));
const LinkDialog = lazy(() => import('../features/blocks/LinkDialog'));
const RestoreDialog = lazy(() => import('../features/settings/RestoreDialog'));
const BackupDialog = lazy(() => import('../features/settings/BackupDialog'));
const EmptyTrashDialog = lazy(() => import('../features/settings/EmptyTrashDialog'));

const DueDialog = lazy(() => import('../features/agenda/DueDialog'));
const QuickCapture = lazy(() => import('../features/capture/QuickCapture'));
const TemplatesDialog = lazy(() => import('../features/templates/TemplatesDialog'));
const PlansDialog = lazy(() => import('../features/plans/PlansDialog'));
const DocumentDialog = lazy(() => import('../features/chrome/DocumentDialog'));
const MiniAppLauncher = lazy(() => import('../features/miniapps/MiniAppLauncher'));
const OrganizerDialog = lazy(() => import('../features/organizer/OrganizerDialog'));

export function Dialogs() {
  const dialog = useUi((s) => s.dialog);
  if (!dialog) return null;
  return (
    <Suspense fallback={null}>
      {dialog.type === 'sharing' && <SharingDialog />}
      {dialog.type === 'acceptShare' && <AcceptShareDialog id={dialog.id} />}
      {dialog.type === 'miniapps' && <MiniAppLauncher />}
      {dialog.type === 'organizer' && <OrganizerDialog />}
      {dialog.type === 'search' && <SearchDialog />}
      {dialog.type === 'palette' && <CommandPalette />}
      {dialog.type === 'export' && (
        <ExportDialog ids={dialog.ids} selectionText={dialog.selectionText} />
      )}
      {dialog.type === 'settings' && <SettingsDialog tab={dialog.tab} />}
      {dialog.type === 'shortcuts' && <ShortcutsDialog />}
      {dialog.type === 'transform' && <TransformDialog ids={dialog.ids} />}
      {dialog.type === 'reference' && (
        <ReferenceDialog id={dialog.id} returnFocus={dialog.returnFocus} />
      )}
      {dialog.type === 'focus' && (
        <FocusEditor id={dialog.id} page={dialog.page} query={dialog.query} />
      )}
      {dialog.type === 'crop' && <CropDialog id={dialog.id} />}
      {dialog.type === 'protect' && <ProtectDialog mode={dialog.mode} />}
      {dialog.type === 'link' && <LinkDialog initial={dialog.initial} resolve={dialog.resolve} />}
      {dialog.type === 'restore' && <RestoreDialog />}
      {dialog.type === 'backup' && <BackupDialog />}
      {dialog.type === 'confirmEmptyTrash' && <EmptyTrashDialog />}
      {dialog.type === 'due' && <DueDialog ids={dialog.ids} />}
      {dialog.type === 'capture' && <QuickCapture initialText={dialog.text} />}
      {dialog.type === 'templates' && <TemplatesDialog />}
      {dialog.type === 'document' && <DocumentDialog src={dialog.src} title={dialog.title} />}
      {dialog.type === 'plans' && <PlansDialog focus={dialog.focus} intro={dialog.intro} />}
    </Suspense>
  );
}
