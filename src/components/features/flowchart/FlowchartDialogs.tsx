import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Node } from 'reactflow';
import { useSessionStore, type FlowchartData, type FlowchartDraft, type SavedItem } from '@/lib/stores/session-store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Clock, FolderOpen, Plus, Save, Trash2 } from 'lucide-react';
import { formatRelativeDate } from '@/lib/date-format';
import { toast } from 'sonner';
import { nodeDescription, nodeLabel, type FlowNodeData, type NodeType } from '@/lib/flowchart';

// Toolbar buttons show only their icon on phones; the text stays as their name.
const COMPACT_LABEL = 'sr-only sm:not-sr-only';

type SavedFlowchart = SavedItem<FlowchartData>;

export interface NodeFormValues {
    label: string;
    description: string;
    type: NodeType;
    strength: 'strong' | 'moderate' | 'weak';
}

export function LoadFlowchartDialog({ savedFlowcharts, onLoad }: { savedFlowcharts: SavedFlowchart[]; onLoad: (item: SavedFlowchart) => void }) {
    const { t } = useTranslation();
    const deleteSaved = useSessionStore((state) => state.deleteSaved);
    const saveFlowchart = useSessionStore((state) => state.saveFlowchart);
    const [open, setOpen] = useState(false);

    // A saved flowchart can be saved again exactly, so delete acts at once and offers Undo.
    // One delete per chart at a time: a second click while the first is in flight would
    // offer a second Undo, and two Undos would save two copies.
    const [deletingIds, setDeletingIds] = useState<ReadonlySet<string>>(new Set());

    const handleDelete = async (item: SavedFlowchart, e: React.MouseEvent) => {
        e.stopPropagation();
        if (deletingIds.has(item.id)) return;
        setDeletingIds((ids) => new Set(ids).add(item.id));
        try {
            await deleteSaved('flowchart', item.id);
            toast(t('flowchart.deletedNamed', { title: item.title, defaultValue: 'Deleted {{title}}' }), {
                action: {
                    label: t('common.undo', 'Undo'),
                    onClick: () => {
                        void saveFlowchart(item.title, item.data, item.debateId ?? null)
                            .catch(() => toast.error(t('flowchart.restoreFailed', 'Could not restore the flowchart')));
                    },
                },
            });
        } catch {
            toast.error(t('flowchart.deleteFailedToast'));
        } finally {
            setDeletingIds((ids) => {
                const next = new Set(ids);
                next.delete(item.id);
                return next;
            });
        }
    };

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                    <FolderOpen className="h-4 w-4 sm:mr-2" />
                    <span className={COMPACT_LABEL}>{t('flowchart.load')}</span>
                </Button>
            </DialogTrigger>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>{t('flowchart.savedFlowcharts')}</DialogTitle>
                    <DialogDescription>{t('flowchart.savedFlowchartsDesc')}</DialogDescription>
                </DialogHeader>
                <div className="space-y-2 py-4 max-h-[60vh] overflow-y-auto">
                    {savedFlowcharts.length === 0 ? (
                        <div className="text-center py-8 text-muted-foreground">{t('flowchart.noSavedFlowcharts')}</div>
                    ) : (
                        savedFlowcharts.map((item) => (
                            // Load and Delete are sibling buttons, not a button inside a clickable row,
                            // so no click or key press on one can reach the other.
                            <div key={item.id} className="flex items-center gap-2 rounded-lg border bg-card p-1 pr-2 transition-colors hover:bg-accent/50">
                                <button
                                    type="button"
                                    className="min-w-0 flex-1 space-y-1 rounded-md p-2 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                                    onClick={() => {
                                        onLoad(item);
                                        setOpen(false);
                                    }}
                                >
                                    <div className="font-medium wrap-break-word">{item.title}</div>
                                    <div className="text-xs text-muted-foreground flex items-center gap-1">
                                        <Clock className="h-3 w-3" />
                                        {formatRelativeDate(item.createdAt)}
                                    </div>
                                </button>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-9 w-9 shrink-0 text-destructive"
                                    disabled={deletingIds.has(item.id)}
                                    onClick={(e) => { void handleDelete(item, e); }}
                                    aria-label={t('flowchart.deleteNamed', { title: item.title, defaultValue: 'Delete {{title}}' })}
                                >
                                    <Trash2 className="h-4 w-4" />
                                </Button>
                            </div>
                        ))
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}

export function SaveFlowchartDialog({
    chartKey,
    savedChart,
    onSave,
}: {
    chartKey: number;
    savedChart: FlowchartDraft['saved'];
    onSave: (title: string, asCopy: boolean) => Promise<boolean>;
}) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [title, setTitle] = useState(savedChart?.title ?? '');
    const [titleError, setTitleError] = useState(false);
    // A second click while the first save is on its way would store the chart twice.
    const [saving, setSaving] = useState(false);
    const titleRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        setTitle(savedChart?.title ?? '');
    }, [chartKey, savedChart?.title]);

    const submit = async (asCopy: boolean) => {
        if (!title.trim()) {
            setTitleError(true);
            titleRef.current?.focus();
            return;
        }
        setSaving(true);
        if (await onSave(title.trim(), asCopy)) setOpen(false);
        setSaving(false);
    };

    return (
        <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (next) setTitleError(false); }}>
            <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                    <Save className="h-4 w-4 sm:mr-2" />
                    <span className={COMPACT_LABEL}>{t('flowchart.save')}</span>
                </Button>
            </DialogTrigger>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t('flowchart.saveFlowchartDialog')}</DialogTitle>
                    <DialogDescription>{t('flowchart.saveFlowchartDialogDesc')}</DialogDescription>
                </DialogHeader>
                <form className="contents" onSubmit={(event) => { event.preventDefault(); void submit(false); }}>
                    <div className="space-y-4 py-4">
                        <div className="space-y-2">
                            <Label htmlFor="flowchart-save-title">{t('flowchart.titleField')}</Label>
                            <Input
                                id="flowchart-save-title"
                                ref={titleRef}
                                placeholder={t('flowchart.titlePlaceholder')}
                                value={title}
                                aria-invalid={titleError}
                                aria-describedby={titleError ? 'flowchart-save-title-error' : undefined}
                                onChange={(e) => {
                                    setTitle(e.target.value);
                                    if (titleError) setTitleError(false);
                                }}
                            />
                            {titleError && (
                                <p id="flowchart-save-title-error" role="alert" className="text-sm text-destructive">
                                    {t('flowchart.titleRequired')}
                                </p>
                            )}
                        </div>
                    </div>
                    <DialogFooter>
                        {savedChart && (
                            <Button type="button" variant="outline" disabled={saving} onClick={() => void submit(true)}>
                                {t('flowchart.saveAsNew', 'Save as a new chart')}
                            </Button>
                        )}
                        <Button type="submit" disabled={saving}>{savedChart ? t('flowchart.saveChanges', 'Save changes') : t('flowchart.saveFlowchart')}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

function NodeEditorForm({ editingNode, onSave }: { editingNode: Node<FlowNodeData> | null; onSave: (values: NodeFormValues, editingNodeId: string | null) => void }) {
    const { t } = useTranslation();
    const [label, setLabel] = useState(() => (editingNode ? nodeLabel(editingNode.data, t) : ''));
    const [description, setDescription] = useState(() => (editingNode ? nodeDescription(editingNode.data, t) : ''));
    const [type, setType] = useState<NodeType>(() => editingNode?.data.type ?? 'contention');
    const [strength, setStrength] = useState<'strong' | 'moderate' | 'weak'>(() => editingNode?.data.strength ?? 'moderate');
    const [labelError, setLabelError] = useState(false);
    const labelRef = useRef<HTMLInputElement>(null);

    const handleSubmit = (event: React.FormEvent) => {
        event.preventDefault();
        if (!label.trim()) {
            setLabelError(true);
            labelRef.current?.focus();
            return;
        }
        onSave({ label, description, type, strength }, editingNode?.id ?? null);
    };

    return (
        <>
            <DialogHeader>
                <DialogTitle>{editingNode ? t('flowchart.editNode') : t('flowchart.addNodeDialog')}</DialogTitle>
                <DialogDescription>{editingNode ? t('flowchart.editNodeDesc') : t('flowchart.addNodeDialogDesc')}</DialogDescription>
            </DialogHeader>
            <form className="contents" onSubmit={handleSubmit}>
                <div className="space-y-4 py-4">
                    <div className="space-y-2">
                        <Label htmlFor="flowchart-node-label">{t('flowchart.labelField')}</Label>
                        <Input
                            id="flowchart-node-label"
                            ref={labelRef}
                            placeholder={t('flowchart.labelPlaceholder')}
                            value={label}
                            aria-invalid={labelError}
                            aria-describedby={labelError ? 'flowchart-node-label-error' : undefined}
                            onChange={(e) => {
                                setLabel(e.target.value);
                                if (labelError) setLabelError(false);
                            }}
                        />
                        {labelError && (
                            <p id="flowchart-node-label-error" role="alert" className="text-sm text-destructive">
                                {t('flowchart.labelRequired')}
                            </p>
                        )}
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="flowchart-node-description">{t('flowchart.descriptionField')}</Label>
                        <Textarea id="flowchart-node-description" placeholder={t('flowchart.descPlaceholder')} value={description} onChange={(e) => setDescription(e.target.value)} />
                    </div>
                    <div className="space-y-2">
                        <Label id="flowchart-node-type-label" htmlFor="flowchart-node-type">{t('flowchart.typeField')}</Label>
                        <Select value={type} onValueChange={(v) => setType(v as NodeType)}>
                            <SelectTrigger id="flowchart-node-type" aria-labelledby="flowchart-node-type-label"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="contention">{t('flowchart.typeArgument')}</SelectItem>
                                <SelectItem value="attack">{t('flowchart.typeAttack')}</SelectItem>
                                <SelectItem value="rebuttal">{t('flowchart.typeRebuttal')}</SelectItem>
                                <SelectItem value="dropped">{t('flowchart.typeDropped')}</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    {type === 'contention' && (
                        <div className="space-y-2">
                            <Label id="flowchart-node-strength-label" htmlFor="flowchart-node-strength">{t('flowchart.strengthField')}</Label>
                            <Select value={strength} onValueChange={(v) => setStrength(v as 'strong' | 'moderate' | 'weak')}>
                                <SelectTrigger id="flowchart-node-strength" aria-labelledby="flowchart-node-strength-label"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="strong">{t('flowchart.strengthStrong')}</SelectItem>
                                    <SelectItem value="moderate">{t('flowchart.strengthModerate')}</SelectItem>
                                    <SelectItem value="weak">{t('flowchart.strengthWeak')}</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    )}
                </div>
                <DialogFooter>
                    <Button type="submit">{editingNode ? t('flowchart.saveChanges') : t('flowchart.addNode')}</Button>
                </DialogFooter>
            </form>
        </>
    );
}

export function NodeEditorDialog({
    open,
    editingNode,
    onOpenChange,
    onOpenAdd,
    onSave,
}: {
    open: boolean;
    editingNode: Node<FlowNodeData> | null;
    onOpenChange: (open: boolean) => void;
    onOpenAdd: () => void;
    onSave: (values: NodeFormValues, editingNodeId: string | null) => void;
}) {
    const { t } = useTranslation();
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogTrigger asChild>
                <Button variant="outline" size="sm" onClick={onOpenAdd}>
                    <Plus className="h-4 w-4 mr-2" />
                    {t('flowchart.addNode')}
                </Button>
            </DialogTrigger>
            <DialogContent>
                <NodeEditorForm key={editingNode?.id ?? 'new'} editingNode={editingNode} onSave={onSave} />
            </DialogContent>
        </Dialog>
    );
}
