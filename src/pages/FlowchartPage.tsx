import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import ReactFlow, {
    addEdge,
    Background,
    BackgroundVariant,
    ReactFlowProvider,
    useEdgesState,
    useNodesState,
    type Connection,
    type Edge,
    type FitViewOptions,
    type Node,
    type ReactFlowInstance,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { toPng } from 'html-to-image';
import { Download, FileInput, LayoutGrid } from 'lucide-react';
import { toast } from 'sonner';
import { useSessionStore, type FlowchartData, type FlowchartDraft, type SavedItem } from '@/lib/stores/session-store';
import { useDebateStore } from '@/lib/stores/debate-store';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CurrentDebateStrip } from '@/components/features/debate/CurrentDebateStrip';
import { WorkspaceToolScope, useWorkspaceToolScope } from '@/components/features/workspace/WorkspaceToolScope';
import {
    caseHasFlowchart,
    edgeLabel,
    edgeOfKind,
    editNodeData,
    flowchartFromCase,
    nodeLabel,
    sameChart,
    starterFlowchart,
    studentNodeData,
    type EdgeKind,
    type FlowNodeData,
    type NodeType,
} from '@/lib/flowchart';
import {
    CanvasControlsBar,
    CustomNode,
    FlowchartMiniMap,
    FlowchartStatsBar,
    LocalizedA11yDescriptions,
    LocalizedControls,
    SelectedNodeBar,
} from '@/components/features/flowchart/FlowchartParts';
import {
    LoadFlowchartDialog,
    NodeEditorDialog,
    SaveFlowchartDialog,
    type NodeFormValues,
} from '@/components/features/flowchart/FlowchartDialogs';

const FIT_VIEW: FitViewOptions = { padding: 0.2 };
// React Flow only listens for Backspace; Windows and Linux students press Delete, as the help text says.
const DELETE_KEYS = ['Backspace', 'Delete'];
// Toolbar buttons show only their icon on phones; the text stays as their name.
const COMPACT_LABEL = 'sr-only sm:not-sr-only';
// Edge labels get 24px-tall pills. The invisible stroke that takes an edge tap is sized
// in screen pixels in index.css, from the --flow-zoom the canvas sets below.
const EDGE_LABEL_PADDING: [number, number] = [8, 6];
const nodeTypes = { custom: CustomNode };

export default function FlowchartPage() {
    const workspace = useWorkspaceToolScope('flowchart');
    const { t } = useTranslation();
    const {
        pendingFlowchartData,
        setPendingFlowchartData,
        saveFlowchart,
        savedFlowcharts: allSavedFlowcharts,
        generateResult,
        generateResultDebateId,
        setFlowchartDraft,
    } = useSessionStore();
    // Saved flowcharts follow the Current Debate; one-off mode shows one-off flowcharts.
    const flowchartScope = useDebateStore((state) => (state.oneOff ? null : state.currentDebateId));
    const savedFlowcharts = allSavedFlowcharts.filter((item) => (item.debateId ?? null) === flowchartScope);
    // The case on the Generate page, when it belongs to the same debate as these flowcharts.
    // A case restored before results recorded their debate is not offered.
    const currentCase = !workspace.context && caseHasFlowchart(generateResult) && generateResultDebateId !== undefined && generateResultDebateId === flowchartScope
        ? generateResult
        : null;

    const [starter] = useState(() => starterFlowchart(t));
    // The chart left in this debate, or the template.
    const [opened] = useState(() => (workspace.context ? undefined : useSessionStore.getState().flowchartDrafts[flowchartScope ?? '']));
    const [nodes, setNodes, onNodesChange] = useNodesState<FlowNodeData>(opened?.data.nodes ?? starter.nodes);
    const [edges, setEdges, onEdgesChange] = useEdgesState(opened?.data.edges ?? starter.edges);
    // Screen readers name an edge by the nodes it joins, not by internal ids, and edge
    // labels follow the language. Only the canvas gets these; saved charts keep plain edges.
    // Keyed on ids and titles, so dragging a node does not rebuild every edge.
    const nodeTitlesKey = JSON.stringify(nodes.map((node) => [node.id, node.data ? nodeLabel(node.data, t) : '']));
    const nodeTitles = useMemo(() => new Map<string, string>(JSON.parse(nodeTitlesKey) as Array<[string, string]>), [nodeTitlesKey]);
    const labelledEdges = useMemo(() => edges.map((edge) => ({
        ...edge,
        labelBgPadding: EDGE_LABEL_PADDING,
        label: edgeLabel(edge, t),
        ariaLabel: t('flowchart.edgeAriaLabel', {
            source: nodeTitles.get(edge.source) || edge.source,
            target: nodeTitles.get(edge.target) || edge.target,
        }),
    })), [edges, nodeTitles, t]);

    // Every chart hangs off its thesis, so the keyboard cannot delete it either. Saved charts keep plain nodes.
    const canvasNodes = useMemo(() => nodes.map((node) => (node.id === 'thesis' ? { ...node, deletable: false } : node)), [nodes]);

    const [savedChart, setSavedChart] = useState<FlowchartDraft['saved']>(opened?.saved ?? null);
    // Each chart gets a fresh canvas, which fits it once its nodes have sizes.
    const [chartKey, setChartKey] = useState(0);
    const [selectedNode, setSelectedNode] = useState<string | null>(null);
    const [layoutAnimating, setLayoutAnimating] = useState(false);
    const [selectedEdgeType, setSelectedEdgeType] = useState<EdgeKind>('support');
    const [nodeDialogOpen, setNodeDialogOpen] = useState(false);
    const [editingNode, setEditingNode] = useState<Node<FlowNodeData> | null>(null);

    const flowInstanceRef = useRef<ReactFlowInstance | null>(null);
    const onFlowInit = useCallback((instance: ReactFlowInstance) => {
        flowInstanceRef.current = instance;
    }, []);
    // The canvas changing width (a rotated phone, a resized window) fits the chart again.
    // A new chart remounts the canvas element, so the observer follows the key.
    const canvasRef = useRef<HTMLDivElement>(null);
    const canvasSize = useRef({ width: 0, height: 0 });
    // Edge tap strokes are sized in screen pixels from this (see index.css).
    const writeFlowZoom = useCallback((_: unknown, viewport: { zoom: number }) => {
        canvasRef.current?.style.setProperty('--flow-zoom', String(viewport.zoom));
    }, []);
    useEffect(() => {
        const element = canvasRef.current;
        if (!element) return;
        let frame = 0;
        const observer = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect;
            const widthChanged = canvasSize.current.width !== 0 && Math.round(canvasSize.current.width) !== Math.round(width);
            canvasSize.current = { width, height };
            // Only width: a phone's browser bar changes the height while scrolling.
            if (!widthChanged) return;
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => void flowInstanceRef.current?.fitView(FIT_VIEW));
        });
        observer.observe(element);
        return () => {
            observer.disconnect();
            cancelAnimationFrame(frame);
        };
    }, [chartKey]);

    // Node ids repeat across charts, so an Undo (a deleted node, a built case) belongs to
    // the chart it came from: loading another chart retires that Undo.
    const chartVersion = useRef(0);
    const undoToasts = useRef(new Set<string | number>());
    const replaceChart = useCallback((data: FlowchartData, saved: FlowchartDraft['saved'] = null) => {
        chartVersion.current += 1;
        undoToasts.current.forEach((id) => toast.dismiss(id));
        undoToasts.current.clear();
        setNodes(data.nodes);
        setEdges(data.edges);
        setSavedChart(saved);
        setSelectedNode(null);
        setChartKey((key) => key + 1);
    }, [setNodes, setEdges]);

    // The latest openChart, for a chart handed over by another page.
    const openChartRef = useRef<(message: string, data: FlowchartData, saved: FlowchartDraft['saved']) => void>(() => undefined);

    // The chart is kept per debate, so leaving the page, a reload or a switch to
    // another debate and back finds it as it was. An untouched template is not kept.
    const canvas = useRef<{ scope: string | null; draft: FlowchartDraft }>({
        scope: flowchartScope,
        draft: { data: { nodes, edges }, saved: savedChart },
    });
    const keepChart = useCallback(() => {
        const { scope, draft } = canvas.current;
        if (workspace.context) return;
        const { saved } = draft;
        if (!saved || saved.debateId === undefined || saved.debateId === scope) {
            setFlowchartDraft(scope, sameChart(draft.data, starter) ? null : draft);
            return;
        }
        // Another debate's chart, opened from History: only its unsaved edits are kept, for the next time it is opened.
        const row = useSessionStore.getState().savedFlowcharts.find((item) => item.id === saved.id);
        setFlowchartDraft(saved.id, row && !sameChart(draft.data, row.data) ? draft : null);
    }, [setFlowchartDraft, starter, workspace.context]);
    useEffect(() => {
        if (canvas.current.scope !== flowchartScope) {
            keepChart();
            const kept = useSessionStore.getState().flowchartDrafts[flowchartScope ?? ''];
            canvas.current = { scope: flowchartScope, draft: kept ?? { data: starter, saved: null } };
            replaceChart(canvas.current.draft.data, canvas.current.draft.saved);
            return;
        }
        canvas.current.draft = { data: { nodes, edges }, saved: savedChart };
        const timer = window.setTimeout(keepChart, 500);
        return () => window.clearTimeout(timer);
    }, [edges, flowchartScope, keepChart, nodes, replaceChart, savedChart, starter]);
    useEffect(() => keepChart, [keepChart]);

    useEffect(() => {
        if (!pendingFlowchartData) return;
        setPendingFlowchartData(null);
        const { data, saved } = pendingFlowchartData;
        const edited = saved && useSessionStore.getState().flowchartDrafts[saved.id];
        openChartRef.current(saved ? t('flowchart.loadedToast') : t('flowchart.builtFromCase'), edited?.data ?? data, saved);
    }, [pendingFlowchartData, setPendingFlowchartData, t]);

    const onConnect = useCallback((connection: Connection) => {
        if (!connection.source || !connection.target) return;
        // addEdge names the edge after its endpoints and handles, and skips duplicates.
        const { label, data, style, markerEnd } = edgeOfKind(selectedEdgeType, connection.source, connection.target, t);
        setEdges((eds) => addEdge({ ...connection, label, data, style, markerEnd }, eds));
    }, [selectedEdgeType, setEdges, t]);

    const handleSaveNode = useCallback((values: NodeFormValues, editingNodeId: string | null) => {
        const strength = values.type === 'contention' ? values.strength : undefined;
        if (editingNodeId) {
            setNodes((nds) => nds.map((node) => (
                node.id === editingNodeId
                    ? { ...node, data: editNodeData(node.data, { label: values.label, description: values.description, type: values.type, strength }, t) }
                    : node
            )));
        } else {
            // A new node appears in the middle of what the user is looking at.
            const { width, height } = canvasSize.current;
            const viewport = flowInstanceRef.current?.getViewport();
            const centre = viewport && width
                ? { x: (width / 2 - viewport.x) / viewport.zoom, y: (height / 2 - viewport.y) / viewport.zoom }
                : { x: 400, y: 250 };
            setNodes((nds) => [...nds, {
                id: `node-${Date.now()}`,
                type: 'custom',
                position: { x: centre.x - 100, y: centre.y - 40 },
                data: studentNodeData({ label: values.label, description: values.description, type: values.type, strength }),
            }]);
        }
        setEditingNode(null);
        setNodeDialogOpen(false);
    }, [setNodes, t]);

    const handleSaveFlowchart = async (title: string, asCopy: boolean): Promise<boolean> => {
        try {
            // A chart opened from another debate stays that debate's, also as a copy.
            const { debates, hydrated } = useDebateStore.getState();
            const debateGone = hydrated && savedChart?.debateId && !debates.some((debate) => debate.id === savedChart.debateId);
            const debateId = workspace.context ? null : savedChart?.debateId !== undefined && !debateGone ? savedChart.debateId : flowchartScope;
            const id = await saveFlowchart(title, { nodes, edges }, debateId, asCopy ? undefined : savedChart?.id);
            // The edits went into the copy, so the first chart opens again as it was saved.
            if (asCopy && savedChart) setFlowchartDraft(savedChart.id, null);
            setSavedChart({ id, title, debateId });
            await workspace.attach({ title }, { nodes, edges });
            toast.success(t('flowchart.savedToast'));
            return true;
        } catch (error) {
            toast.error(t('flowchart.saveFailedToast'));
            console.error(error);
            return false;
        }
    };

    // Another chart replaces the canvas, so Undo puts the previous one back.
    const openChart = (message: string, data: FlowchartData, saved: FlowchartDraft['saved'] = null) => {
        const previous = { nodes, edges };
        const previousSaved = savedChart;
        replaceChart(data, saved);
        const version = chartVersion.current;
        undoToasts.current.add(toast.success(message, {
            action: {
                label: t('common.undo', 'Undo'),
                onClick: () => {
                    if (chartVersion.current === version) replaceChart(previous, previousSaved);
                },
            },
        }));
    };
    openChartRef.current = openChart;

    const buildFromCase = () => {
        if (currentCase) openChart(t('flowchart.builtFromCase'), flowchartFromCase(currentCase, t));
    };

    const handleLoadFlowchart = (item: SavedItem<FlowchartData>) => {
        openChart(t('flowchart.loadedToast'), item.data, { id: item.id, title: item.title, debateId: item.debateId ?? null });
    };

    // Deleting acts at once; Undo puts the nodes and edges back.
    const offerUndo = useCallback((label: string, removedNodes: Node<FlowNodeData>[], removedEdges: Edge[]) => {
        const version = chartVersion.current;
        const undo = toast(t('flowchart.nodeDeletedNamed', { label, defaultValue: 'Deleted {{label}}' }), {
            action: {
                label: t('common.undo', 'Undo'),
                onClick: () => {
                    if (chartVersion.current !== version) return;
                    setNodes((nds) => [...nds, ...removedNodes.filter((node) => !nds.some((n) => n.id === node.id))]);
                    setEdges((eds) => [...eds, ...removedEdges.filter((edge) => !eds.some((e) => e.id === edge.id))]);
                },
            },
        });
        undoToasts.current.add(undo);
    }, [setNodes, setEdges, t]);

    // The keyboard and the Delete button both end here. `nodes` and `edges` still hold what is going.
    const handleNodesDelete = useCallback((removed: Node[]) => {
        const ids = new Set(removed.map((node) => node.id));
        const removedNodes = nodes.filter((node) => ids.has(node.id));
        setSelectedNode((current) => (current && ids.has(current) ? null : current));
        offerUndo(
            removedNodes.map((node) => nodeLabel(node.data, t)).join(', '),
            removedNodes,
            // An edge selected with the nodes went with them.
            edges.filter((edge) => ids.has(edge.source) || ids.has(edge.target) || edge.selected),
        );
    }, [nodes, edges, offerUndo, t]);

    const handleEdgesDelete = useCallback((removed: Edge[]) => {
        // A selected node takes its edges with it, and its own Undo brings them back.
        if (nodes.some((node) => node.selected && node.id !== 'thesis')) return;
        const ids = new Set(removed.map((edge) => edge.id));
        offerUndo(removed.map((edge) => edge.ariaLabel).join(', '), [], edges.filter((edge) => ids.has(edge.id)));
    }, [nodes, edges, offerUndo]);

    const deleteSelectedNode = useCallback(() => {
        const removedNode = nodes.find((node) => node.id === selectedNode);
        if (!removedNode || removedNode.id === 'thesis') return;
        setNodes((nds) => nds.filter((n) => n.id !== removedNode.id));
        setEdges((eds) => eds.filter((e) => e.source !== removedNode.id && e.target !== removedNode.id));
        handleNodesDelete([removedNode]);
    }, [selectedNode, nodes, setNodes, setEdges, handleNodesDelete]);

    const autoLayout = useCallback(() => {
        const lanes: Record<NodeType, number> = { thesis: 60, contention: 230, attack: 420, rebuttal: 610, dropped: 420 };
        const grouped = nodes.reduce((acc, node) => {
            const type = node.data.type;
            acc[type] = [...(acc[type] || []), node.id];
            return acc;
        }, {} as Record<NodeType, string[]>);

        // Nodes glide to their lanes (a transition only while laying out, so dragging stays direct),
        // and the view fits the result in step.
        setLayoutAnimating(true);
        setNodes((currentNodes) => currentNodes.map((node) => {
            const group = grouped[node.data.type] || [node.id];
            const index = group.indexOf(node.id);
            const spacing = node.data.type === 'thesis' ? 0 : 280;
            return { ...node, position: { x: 400 + (index - (group.length - 1) / 2) * spacing, y: lanes[node.data.type] } };
        }));
        requestAnimationFrame(() => void flowInstanceRef.current?.fitView({ duration: 250, padding: 0.2 }));
        window.setTimeout(() => setLayoutAnimating(false), 300);
    }, [nodes, setNodes]);

    const exportToPng = useCallback(() => {
        const flowElement = canvasRef.current?.querySelector<HTMLElement>('.react-flow');
        if (!flowElement) return;
        // The canvas size comes from its ResizeObserver, so exporting forces no layout.
        const background = getComputedStyle(document.documentElement).getPropertyValue('--background').trim();
        toPng(flowElement, {
            backgroundColor: background ? `hsl(${background})` : '#ffffff',
            width: Math.round(canvasSize.current.width),
            height: Math.round(canvasSize.current.height),
        }).then((dataUrl) => {
            const link = document.createElement('a');
            link.download = 'debate-flowchart.png';
            link.href = dataUrl;
            link.click();
        }).catch(() => {
            toast.error(t('flowchart.exportFailedToast', 'Could not export flowchart.'));
        });
    }, [t]);

    const openAddDialog = useCallback(() => { setEditingNode(null); setNodeDialogOpen(true); }, []);
    const openEditDialog = useCallback((node: Node<FlowNodeData>) => { setEditingNode(node); setNodeDialogOpen(true); }, []);
    const activeSelectedNode = selectedNode ? nodes.find((item) => item.id === selectedNode) ?? null : null;

    return (
        <div className="container space-y-6 px-4 py-8">
            <WorkspaceToolScope context={workspace.context} />
            <PageHeader className="mb-0" title={t('flowchart.title')} />
            <CurrentDebateStrip hidden={Boolean(workspace.context)} className="mb-0" />
            <Card>
                <CardHeader className="pb-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap gap-2">
                            <LoadFlowchartDialog savedFlowcharts={savedFlowcharts} onLoad={handleLoadFlowchart} />
                            <SaveFlowchartDialog chartKey={chartKey} savedChart={savedChart} onSave={handleSaveFlowchart} />
                            <div className="w-px h-8 bg-border mx-1" aria-hidden="true" />
                            <NodeEditorDialog open={nodeDialogOpen} editingNode={editingNode} onOpenChange={setNodeDialogOpen} onOpenAdd={openAddDialog} onSave={handleSaveNode} />

                            <Select value={selectedEdgeType} onValueChange={(value) => setSelectedEdgeType(value as EdgeKind)}>
                                <SelectTrigger className="h-9 w-[132px]" aria-label={t('flowchart.edgeTypeLabel')}>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="support">{t('flowchart.edgeSupport', 'Support')}</SelectItem>
                                    <SelectItem value="attack">{t('flowchart.edgeAttack', 'Attack')}</SelectItem>
                                    <SelectItem value="rebuttal">{t('flowchart.edgeRebuttal', 'Rebuttal')}</SelectItem>
                                </SelectContent>
                            </Select>

                            <Button variant="outline" size="sm" onClick={autoLayout}>
                                <LayoutGrid className="h-4 w-4 sm:mr-2" />
                                <span className={COMPACT_LABEL}>{t('flowchart.autoLayout')}</span>
                            </Button>

                            <Button variant="outline" size="sm" onClick={exportToPng}>
                                <Download className="h-4 w-4 sm:mr-2" />
                                <span className={COMPACT_LABEL}>{t('flowchart.exportPng')}</span>
                            </Button>

                            {currentCase && (
                                <Button variant="outline" size="sm" onClick={buildFromCase}>
                                    <FileInput className="h-4 w-4 sm:mr-2" />
                                    <span className={COMPACT_LABEL}>{t('flowchart.buildFromCase')}</span>
                                </Button>
                            )}
                        </div>
                    </div>
                </CardHeader>
                <CardContent className="p-0">
                    <FlowchartStatsBar nodes={nodes} />
                    {activeSelectedNode && <SelectedNodeBar node={activeSelectedNode} onEdit={openEditDialog} onDelete={deleteSelectedNode} />}

                    <ReactFlowProvider key={chartKey}>
                        <div ref={canvasRef} className={`h-[50vh] min-h-[400px] w-full${layoutAnimating ? ' flow-layout-animating' : ''}`}>
                            <ReactFlow
                                onInit={onFlowInit}
                                onMove={writeFlowZoom}
                                // The page scrolls under the wheel; zoom uses pinch, the controls, or Ctrl+wheel.
                                zoomOnScroll={false}
                                preventScrolling={false}
                                nodes={canvasNodes}
                                edges={labelledEdges}
                                onNodesChange={onNodesChange}
                                onEdgesChange={onEdgesChange}
                                onConnect={onConnect}
                                deleteKeyCode={DELETE_KEYS}
                                onNodesDelete={handleNodesDelete}
                                onEdgesDelete={handleEdgesDelete}
                                onNodeClick={(_, node) => setSelectedNode(node.id)}
                                onNodeDoubleClick={(_, node) => openEditDialog(node as Node<FlowNodeData>)}
                                onPaneClick={() => setSelectedNode(null)}
                                nodeTypes={nodeTypes}
                                fitView
                                fitViewOptions={FIT_VIEW}
                                // A built case is wider than a phone at React Flow's default 0.5.
                                minZoom={0.2}
                                // Top right is clear of the controls and the minimap, and fitting leaves a margin there.
                                attributionPosition="top-right"
                            >
                                <LocalizedControls />
                                <LocalizedA11yDescriptions />
                                <FlowchartMiniMap />
                                <Background variant={BackgroundVariant.Dots} gap={12} size={1} />
                            </ReactFlow>
                        </div>
                        <CanvasControlsBar />
                    </ReactFlowProvider>
                </CardContent>
            </Card>
        </div>
    );
}
