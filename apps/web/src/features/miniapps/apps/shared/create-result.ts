import { tr } from '../../../../app/tr';
import { useServices } from '../../../../app/services';
import { useUi } from '../../../../state/ui';

export function useCreateResult(title: string) {
  const services = useServices();
  return (source: string, language: string) => {
    const created = services.commands.create(
      {
        content: {
          kind: 'code',
          source,
          language,
          lineNumbers: false,
          filename: `${title}-resultado.txt`,
        },
      },
      { anchor: { x: 0, y: 0 }, avoidCollisions: true },
    );
    useUi
      .getState()
      .toast({ message: tr('tools.resultCreatedOnBoardOriginalPreserved'), tone: 'success' });
    useUi.getState().select([created]);
  };
}
