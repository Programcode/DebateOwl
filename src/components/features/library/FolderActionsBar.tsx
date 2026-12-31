import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FolderMinus, Pencil, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useSessionStore } from '@/lib/stores/session-store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { offlineErrorDescription, saveSourceErrorToast } from '@/components/features/library/source-helpers';

export function FolderActionsBar({
  selectedFolder,
  folders,
  onSelectFolder,
}: {
  selectedFolder: string;
  folders: string[];
  onSelectFolder: (folder: string) => void;
}) {
  const { t } = useTranslation();
  const renameSourceFolder = useSessionStore((state) => state.renameSourceFolder);
  const deleteSourceFolder = useSessionStore((state) => state.deleteSourceFolder);
  const setFolderActive = useSessionStore((state) => state.setFolderActive);
  const { toast } = useToast();

  const [folderRenameValue, setFolderRenameValue] = useState(selectedFolder === 'all' ? '' : selectedFolder);
  const [mergeTarget, setMergeTarget] = useState<string | null>(null);
  const [merging, setMerging] = useState(false);
  const [mergeError, setMergeError] = useState(false);

  useEffect(() => {
    setFolderRenameValue(selectedFolder === 'all' ? '' : selectedFolder);
  }, [selectedFolder]);

  const showFolderError = (error: unknown) => {
    toast(saveSourceErrorToast(error, t, t('libraryPage.folderUpdateFailed', 'Could not change this folder')));
  };

  const renameFolderTo = async (from: string, nextName: string) => {
    await renameSourceFolder(from, nextName);
    onSelectFolder(nextName);
    toast({ title: t('libraryPage.folderRenamed', 'Folder renamed'), description: t('libraryPage.folderRenamedDesc', 'Sources in this folder were moved to the new name.') });
  };

  const handleRenameFolder = async () => {
    if (selectedFolder === 'all' || selectedFolder === 'General') return;
    const nextName = folderRenameValue.trim();
    if (!nextName || nextName === selectedFolder) return;
    // Merging into an existing folder can't be split again, so it asks first.
    if (folders.includes(nextName)) {
      setMergeTarget(nextName);
      return;
    }
    await renameFolderTo(selectedFolder, nextName).catch(showFolderError);
  };

  const handleDeleteSelectedFolder = async () => {
    if (selectedFolder === 'all' || selectedFolder === 'General') return;
    try {
      await deleteSourceFolder(selectedFolder, 'move-to-general');
    } catch (error) {
      showFolderError(error);
      return;
    }
    onSelectFolder('General');
    toast({ title: t('libraryPage.folderDeleted', 'Folder deleted'), description: t('libraryPage.folderDeletedDesc', 'Sources were moved to General.') });
  };

  const handleSetSelectedFolderActive = async (isActive: boolean) => {
    if (selectedFolder === 'all') return;
    try {
      await setFolderActive(selectedFolder, isActive);
    } catch (error) {
      toast({
        title: t('libraryPage.folderUpdateFailed', 'Could not change this folder'),
        description: offlineErrorDescription(error, t) ?? t('libraryPage.toggleFailedDesc', 'It is back to how it was. Try again.'),
        variant: 'destructive',
      });
    }
  };

  if (selectedFolder === 'all') return null;

  return (
    <>
      <div className="rounded-lg border bg-muted/30 p-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-medium">{t('libraryPage.folderActions', 'Folder actions')}</p>
            <p className="text-xs text-muted-foreground">
              {t('libraryPage.folderActionsDesc', 'Rename, delete, or change grounding for every source in this folder.')}
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="flex gap-2">
              <Input
                aria-label={t('libraryPage.renameFolder', 'Rename folder')}
                className="h-9 min-w-0 sm:w-44"
                value={folderRenameValue}
                disabled={selectedFolder === 'General'}
                onChange={(event) => setFolderRenameValue(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') void handleRenameFolder(); }}
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-9 w-9 shrink-0"
                disabled={selectedFolder === 'General' || !folderRenameValue.trim() || folderRenameValue.trim() === selectedFolder}
                onClick={() => void handleRenameFolder()}
                aria-label={t('libraryPage.renameFolder', 'Rename folder')}
              >
                <Pencil className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => void handleSetSelectedFolderActive(true)}>
                <ShieldCheck className="mr-2 h-4 w-4" />
                {t('libraryPage.activateFolder', 'Activate')}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => void handleSetSelectedFolderActive(false)}>
                <ShieldAlert className="mr-2 h-4 w-4" />
                {t('libraryPage.deactivateFolder', 'Deactivate')}
              </Button>
              {selectedFolder !== 'General' && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button type="button" variant="ghost" size="sm" className="text-destructive">
                      <FolderMinus className="mr-2 h-4 w-4" />
                      {t('common.delete', 'Delete')}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t('libraryPage.deleteFolderTitle', 'Delete folder?')}</AlertDialogTitle>
                      <AlertDialogDescription>{t('libraryPage.deleteFolderDesc', 'Sources in this folder will move to General. The sources themselves will not be deleted.')}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t('common.cancel', 'Cancel')}</AlertDialogCancel>
                      <AlertDialogAction onClick={() => void handleDeleteSelectedFolder()}>
                        {t('common.delete', 'Delete')}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </div>
          </div>
        </div>
      </div>

      <AlertDialog open={mergeTarget !== null} onOpenChange={(open) => { if (!open && !merging) { setMergeTarget(null); setMergeError(false); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('libraryPage.mergeFolderTitle', { name: mergeTarget ?? '', defaultValue: 'Merge into {{name}}?' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('libraryPage.folderMergeConfirm', 'A folder with this name already exists. Merge sources into it?')}</AlertDialogDescription>
          </AlertDialogHeader>
          {mergeError && (
            <p role="alert" className="text-sm text-destructive">{t('libraryPage.mergeFailed', 'Could not merge the folders. Try again.')}</p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={merging}>{t('common.cancel', 'Cancel')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={merging}
              onClick={(event) => {
                // Stays open while the write is pending and closes only once it lands.
                event.preventDefault();
                if (!mergeTarget) return;
                setMerging(true);
                setMergeError(false);
                renameFolderTo(selectedFolder, mergeTarget)
                  .then(() => setMergeTarget(null))
                  .catch(() => setMergeError(true))
                  .finally(() => setMerging(false));
              }}
            >
              {merging && <LoadingSpinner size="sm" className="mr-2" />}
              {t('libraryPage.mergeFolders', 'Merge folders')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
