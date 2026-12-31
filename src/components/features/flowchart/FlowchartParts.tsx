import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
    Controls,
    ControlButton,
    Handle,
    MiniMap,
    Position,
    useReactFlow,
    useStore,
    useStoreApi,
    type FitViewOptions,
    type Node,
} from 'reactflow';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
    Plus,
    Minus,
    Maximize,
    Lock,
    Unlock,
    GitBranch,
    Target,
    Swords,
    Shield,
    AlertTriangle,
    Trash2,
    type LucideIcon,
} from 'lucide-react';
import { nodeDescription, nodeLabel, type FlowNodeData, type NodeType } from '@/lib/flowchart';

const FIT_VIEW: FitViewOptions = { padding: 0.2 };
// 12px handles get an invisible 44px hit area on touch.
const HANDLE_CLASS = "bg-white/50! w-3! h-3! border-2! border-white/80! pointer-coarse:after:absolute pointer-coarse:after:-inset-4 pointer-coarse:after:content-['']";

interface NodeMeta {
    // Shades dark enough for white text at 4.5:1.
    card: string;
    icon: LucideIcon;
    typeLabelKey: string;
    legendKey: string;
    badgeClass: string;
    minimap: string;
}

const NODE_META: Record<NodeType, NodeMeta> = {
    thesis: { card: 'border-primary bg-primary text-primary-foreground', icon: Target, typeLabelKey: 'flowchart.legendThesis', legendKey: 'flowchart.legendThesis', badgeClass: '', minimap: '#3b82f6' },
    contention: { card: 'border-emerald-700 bg-emerald-700 text-white', icon: Shield, typeLabelKey: 'flowchart.typeArgument', legendKey: 'flowchart.legendArgument', badgeClass: 'border-emerald-600 text-emerald-700 dark:text-emerald-400', minimap: '#047857' },
    attack: { card: 'border-red-700 bg-red-700 text-white', icon: Swords, typeLabelKey: 'flowchart.typeAttack', legendKey: 'flowchart.legendAttack', badgeClass: 'border-red-600 text-red-700 dark:text-red-400', minimap: '#b91c1c' },
    rebuttal: { card: 'border-blue-700 bg-blue-700 text-white', icon: GitBranch, typeLabelKey: 'flowchart.typeRebuttal', legendKey: 'flowchart.legendRebuttal', badgeClass: 'border-blue-600 text-blue-700 dark:text-blue-400', minimap: '#1d4ed8' },
    dropped: { card: 'border-amber-700 bg-amber-700 text-white', icon: AlertTriangle, typeLabelKey: 'flowchart.typeDropped', legendKey: 'flowchart.legendDropped', badgeClass: 'border-amber-600 text-amber-700 dark:text-amber-400', minimap: '#b45309' },
};

const NODE_TYPE_ORDER: NodeType[] = ['thesis', 'contention', 'attack', 'rebuttal', 'dropped'];

const strengthMeta = {
    strong: { key: 'flowchart.strengthStrong', border: 'border-green-300' },
    moderate: { key: 'flowchart.strengthModerate', border: 'border-yellow-300' },
    weak: { key: 'flowchart.strengthWeak', border: 'border-red-300' },
} as const;

// React Flow 11 writes its keyboard help for nodes and edges, and the name of its
// attribution link, in English, with no prop to change them (v12's ariaLabelConfig
// has one). That text is static, so React never writes it again after mount; the
// translated text takes its place.
export function LocalizedA11yDescriptions(): null {
    const { t } = useTranslation();
    const rfId = useStore((state) => state.rfId);
    const domNode = useStore((state) => state.domNode);
    useEffect(() => {
        const replace = (id: string, text: string) => {
            const element = document.getElementById(id);
            if (element && element.textContent !== text) element.textContent = text;
        };
        replace(`react-flow__node-desc-${rfId}`, t('flowchart.a11yNodeHelp'));
        replace(`react-flow__edge-desc-${rfId}`, t('flowchart.a11yEdgeHelp'));
        domNode?.querySelector('.react-flow__attribution a')?.setAttribute('aria-label', t('flowchart.attribution'));
    }, [rfId, domNode, t]);
    return null;
}

// React Flow's own control buttons have fixed English names, so the canvas
// renders the same four with translated ones.
function useCanvasControls() {
    const { t } = useTranslation();
    const { zoomIn, zoomOut, fitView } = useReactFlow();
    const store = useStoreApi();
    const isInteractive = useStore((state) => state.nodesDraggable || state.nodesConnectable || state.elementsSelectable);
    const minZoomReached = useStore((state) => state.transform[2] <= state.minZoom);
    const maxZoomReached = useStore((state) => state.transform[2] >= state.maxZoom);
    const toggleInteractivity = () => store.setState({
        nodesDraggable: !isInteractive,
        nodesConnectable: !isInteractive,
        elementsSelectable: !isInteractive,
    });
    return [
        { key: 'zoom-in', label: t('flowchart.zoomIn'), icon: <Plus />, onClick: () => zoomIn(), disabled: maxZoomReached },
        { key: 'zoom-out', label: t('flowchart.zoomOut'), icon: <Minus />, onClick: () => zoomOut(), disabled: minZoomReached },
        { key: 'fit', label: t('flowchart.fitView'), icon: <Maximize />, onClick: () => fitView(FIT_VIEW) },
        { key: 'lock', label: t('flowchart.toggleInteractivity'), icon: isInteractive ? <Unlock /> : <Lock />, onClick: toggleInteractivity, pressed: !isInteractive },
    ];
}

// Over the canvas from the small breakpoint up.
export function LocalizedControls() {
    const controls = useCanvasControls();
    return (
        <Controls className="max-sm:hidden!" showZoom={false} showFitView={false} showInteractive={false}>
            {controls.map((control) => (
                <ControlButton key={control.key} onClick={control.onClick} disabled={control.disabled} title={control.label} aria-label={control.label} aria-pressed={control.pressed}>
                    {control.icon}
                </ControlButton>
            ))}
        </Controls>
    );
}

// On phones the canvas is too narrow to float controls over it without covering
// nodes, so the same buttons sit in a row under it.
export function CanvasControlsBar() {
    const { t } = useTranslation();
    const controls = useCanvasControls();
    return (
        <div role="group" aria-label={t('flowchart.canvasControls')} className="flex gap-2 border-t p-2 sm:hidden">
            {controls.map((control) => (
                <Button key={control.key} type="button" variant="outline" size="icon" className="h-11 w-11 [&_svg]:h-4 [&_svg]:w-4" onClick={control.onClick} disabled={control.disabled} title={control.label} aria-label={control.label} aria-pressed={control.pressed}>
                    {control.icon}
                </Button>
            ))}
        </div>
    );
}

export function FlowchartMiniMap() {
    const { t } = useTranslation();
    return (
        // Phones have no room for an overview over the chart.
        <MiniMap
            className="max-sm:hidden"
            ariaLabel={t('flowchart.miniMap')}
            nodeColor={(node) => NODE_META[(node.data as FlowNodeData).type]?.minimap ?? '#6b7280'}
        />
    );
}

export function CustomNode({ data }: { data: FlowNodeData }) {
    const { t } = useTranslation();
    const meta = NODE_META[data.type];
    const Icon = meta.icon;
    const description = nodeDescription(data, t);
    return (
        <div className={`px-4 py-3 shadow-lg rounded-lg border-2 ${meta.card} min-w-[150px] max-w-[250px] relative`}>
            <Handle type="target" position={Position.Top} className={HANDLE_CLASS} />
            <div className="flex items-center gap-2 mb-1">
                <Icon className="h-4 w-4" />
                <Badge variant="secondary" className="text-xs border-current bg-transparent text-inherit hover:bg-transparent">
                    {t(meta.typeLabelKey)}
                </Badge>
            </div>
            <div className="font-semibold text-sm">{nodeLabel(data, t)}</div>
            {description && <div className="text-xs mt-1 line-clamp-2 whitespace-pre-line">{description}</div>}
            {data.strength && (
                <Badge variant="outline" className={`mt-2 text-xs text-white ${strengthMeta[data.strength].border}`}>
                    {t(strengthMeta[data.strength].key)}
                </Badge>
            )}
            <Handle type="source" position={Position.Bottom} className={HANDLE_CLASS} />
        </div>
    );
}

export function FlowchartStatsBar({ nodes }: { nodes: Node<FlowNodeData>[] }) {
    const { t } = useTranslation();
    const stats = useMemo(() => nodes.reduce(
        (acc, node) => {
            acc[node.data.type] = (acc[node.data.type] || 0) + 1;
            return acc;
        },
        {} as Record<NodeType, number>,
    ), [nodes]);

    return (
        <div className="flex flex-wrap gap-2 p-4 border-b bg-muted/30">
            {NODE_TYPE_ORDER.map((type) => {
                const meta = NODE_META[type];
                const Icon = meta.icon;
                return (
                    <Badge key={type} variant="outline" className={meta.badgeClass ? `gap-1 ${meta.badgeClass}` : 'gap-1'}>
                        <Icon className="h-3 w-3" /> {t(meta.legendKey)}: {stats[type] || 0}
                    </Badge>
                );
            })}
        </div>
    );
}

export function SelectedNodeBar({
    node,
    onEdit,
    onDelete,
}: {
    node: Node<FlowNodeData>;
    onEdit: (node: Node<FlowNodeData>) => void;
    onDelete: () => void;
}) {
    const { t } = useTranslation();
    const description = nodeDescription(node.data, t);
    return (
        <div className="border-b bg-card/70 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="secondary">{t('flowchart.selectedNode', 'Selected')}</Badge>
                        <h2 className="truncate text-sm font-semibold">{nodeLabel(node.data, t)}</h2>
                    </div>
                    {description && <p className="mt-1 line-clamp-2 whitespace-pre-line text-sm text-muted-foreground">{description}</p>}
                </div>
                <div className="flex shrink-0 gap-2">
                    <Button variant="outline" size="sm" onClick={() => onEdit(node)}>
                        <GitBranch className="h-4 w-4 mr-2" />
                        {t('flowchart.edit')}
                    </Button>
                    {node.id !== 'thesis' && (
                        <Button variant="destructive" size="sm" onClick={onDelete}>
                            <Trash2 className="h-4 w-4 mr-2" />
                            {t('flowchart.delete')}
                        </Button>
                    )}
                </div>
            </div>
        </div>
    );
}
