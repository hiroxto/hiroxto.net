'use client';

import {
    Accordion,
    Alert,
    Badge,
    Box,
    Button,
    Checkbox,
    Divider,
    Group,
    Input,
    NumberInput,
    type OptionsFilter,
    Paper,
    Select,
    SimpleGrid,
    Stack,
    Switch,
    Text,
    Title,
} from '@mantine/core';
import { ArrowsLeftRightIcon } from '@phosphor-icons/react/dist/csr/ArrowsLeftRight';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { type CSSProperties, type FormEvent, useEffect, useId, useState, useTransition } from 'react';
import { SiteSubpageFrame } from '@/components/common/site-subpage-frame';
import {
    LINE_DEFINITIONS,
    type LineId,
    STATION_NAMES,
    STATION_READINGS,
    type StationId,
} from '@/lib/tokyometro-core/data';
import { formatDistance } from '@/lib/tokyometro-core/format';
import { getRideSegments } from '@/lib/tokyometro-core/routing';
import { stations } from '@/lib/tokyometro-core/stations';
import type { RouteResult } from '@/lib/tokyometro-core/types';
import { allOutsideTransferIds, outsideTransferOptions } from '@/lib/tokyometro-transfer-search/outside-transfers';
import { MAX_OUTSIDE_TRANSFER_COUNT, SEARCH_DURATION_LIMIT_MS } from '@/lib/tokyometro-transfer-search/search';
import type { RouteSearchRequest, RouteSearchResponse } from '@/lib/tokyometro-transfer-search/search-worker-protocol';
import { parseTokyoMetroTransferSearchForm } from '@/lib/tokyometro-transfer-search/validation';
import styles from './tokyometro-transfer-search-page.module.css';

interface TokyoMetroTransferSearchPageProps {
    initialFrom: StationId | null;
    initialTo: StationId | null;
    initialMaximumOutsideTransferCount: number | null;
    initialIncludeInsideTransfers: boolean;
    initialOutsideTransferIds: StationId[];
    initialRequiredOutsideTransferIds?: StationId[];
    initialDurationLimitMs: number;
    queryError: string | null;
}

const noRequiredOutsideTransferIds: StationId[] = [];

const stationOptions = stations.map((station) => ({
    value: station.id,
    reading: STATION_READINGS[station.id],
    label: `${station.name}｜${station.lineIds.map((lineId) => LINE_DEFINITIONS[lineId].name).join('・')}`,
}));

function filterStationOptions({ search, limit }: Parameters<OptionsFilter>[0]) {
    const query = search.trim().toLowerCase();
    return stationOptions
        .filter((option) => option.label.toLowerCase().includes(query) || option.reading.includes(query))
        .slice(0, limit);
}

const unspecifiedMaximumOutsideTransferCount = 'unspecified';
const maximumOutsideTransferCountOptions = [
    { value: unspecifiedMaximumOutsideTransferCount, label: '指定しない' },
    ...Array.from({ length: MAX_OUTSIDE_TRANSFER_COUNT }, (_, index) => ({
        value: String(index + 1),
        label: `${index + 1}回`,
    })),
];

function formatYen(value: number): string {
    return `${value.toLocaleString('ja-JP')}円`;
}

function LineBadge({ lineId }: { lineId: LineId }) {
    const line = LINE_DEFINITIONS[lineId];

    return (
        <span className={styles.lineBadge}>
            <Image
                className={styles.lineCode}
                src={`/assets/tools/tokyometro-transfer-search/lines/${lineId}.svg`}
                alt=""
                width={24}
                height={24}
            />
            {line.name}
        </span>
    );
}

function RouteFlow({ route }: { route: RouteResult }) {
    const firstLeg = route.legs[0];

    return (
        <div className={styles.routeFlow}>
            <div className={styles.stationRow}>
                <span className={styles.stationDot} />
                <Text fw={750}>{STATION_NAMES[firstLeg.fromStationId]}</Text>
            </div>

            {route.legs.map((leg, index) => {
                const transfer = route.transfers[index];
                const lineStyle = { '--line-color': LINE_DEFINITIONS[leg.lineId].color } as CSSProperties;
                // 乗車順に並ぶ隣接駅間の記録から、区間の両端を除いた途中駅だけを表示する。
                const intermediateStationIds = getRideSegments(leg.fromStationId, leg.lineId, leg.toStationId)
                    .filter((segment) => segment.toStationId === leg.toStationId)
                    .flatMap((segment) => segment.rideSteps.slice(0, -1).map((step) => step.toStationId));

                return (
                    <div key={`${leg.lineId}:${leg.fromStationId}:${leg.toStationId}`}>
                        <div className={styles.lineSegment} style={lineStyle}>
                            <span className={styles.lineRail} />
                            <div className={styles.lineDetails}>
                                <LineBadge lineId={leg.lineId} />
                                {intermediateStationIds.length > 0 ? (
                                    <Accordion variant="unstyled" className={styles.intermediateStations}>
                                        <Accordion.Item value="stations">
                                            <Accordion.Control className={styles.stationCount}>
                                                {intermediateStationIds.length}駅
                                            </Accordion.Control>
                                            <Accordion.Panel
                                                classNames={{ content: styles.intermediateStationContent }}
                                            >
                                                <ol className={styles.intermediateStationList}>
                                                    {intermediateStationIds.map((stationId) => (
                                                        <li key={stationId}>{STATION_NAMES[stationId]}</li>
                                                    ))}
                                                </ol>
                                            </Accordion.Panel>
                                        </Accordion.Item>
                                    </Accordion>
                                ) : null}
                            </div>
                        </div>
                        <div className={styles.stationRow}>
                            <span className={styles.stationDot} />
                            <Group gap="xs" wrap="wrap">
                                <Text fw={750}>
                                    {STATION_NAMES[leg.toStationId]}
                                    {transfer != null && transfer.fromStationId !== transfer.toStationId
                                        ? ` / ${STATION_NAMES[transfer.toStationId]}`
                                        : ''}
                                </Text>
                                {transfer != null ? (
                                    <Badge
                                        radius="xs"
                                        variant="outline"
                                        className={
                                            transfer.type === 'outside' ? styles.outsideTransfer : styles.insideTransfer
                                        }
                                    >
                                        {transfer.type === 'outside' ? '改札外乗換' : '改札内乗換'}
                                    </Badge>
                                ) : null}
                            </Group>
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

function DebugDetails({ route }: { route: RouteResult }) {
    return (
        <details className={styles.debugDetails}>
            <summary>デバッグ情報</summary>
            <Stack gap={4} mt="xs">
                <Text size="xs" c="dimmed">
                    実走営業キロ: {formatDistance(route.actualDistanceTenths)}
                </Text>
                <Text size="xs" c="dimmed">
                    運賃計算用最短営業キロ: {formatDistance(route.shortestDistanceTenths)}
                </Text>
                {route.fareCheckpoints.map((checkpoint, index) => (
                    <Text key={checkpoint.stationId} size="xs" c="dimmed">
                        改札外乗換 {index + 1}（{STATION_NAMES[checkpoint.stationId]}）:{' '}
                        {formatDistance(checkpoint.shortestDistanceTenths)} / IC {formatYen(checkpoint.fare.ic)} /
                        きっぷ {formatYen(checkpoint.fare.ticket)}
                    </Text>
                ))}
            </Stack>
        </details>
    );
}

function RouteCard({ route, routeNumber }: { route: RouteResult; routeNumber: number }) {
    const transferLabel =
        route.insideTransferCount === 0
            ? `改札外乗換 ${route.outsideTransferCount}回`
            : `改札外乗換 ${route.outsideTransferCount}回 + 改札内乗換 ${route.insideTransferCount}回`;

    return (
        <Paper withBorder radius="sm" className={styles.resultCard}>
            <Group justify="space-between" align="center" gap="md" p="md" className={styles.resultHeader}>
                <Stack gap={6}>
                    <Text className={styles.routeNumber}>経路 {String(routeNumber).padStart(3, '0')}</Text>
                    <Badge color="dark" variant="filled" radius="xs" size="lg">
                        {transferLabel}
                    </Badge>
                </Stack>
                <Group gap="xl" className={styles.fareSummary}>
                    <div>
                        <Text size="xs" c="dimmed" fw={700}>
                            IC
                        </Text>
                        <Text size="xl" fw={800} className={styles.fareValue}>
                            {formatYen(route.fare.ic)}
                        </Text>
                    </div>
                    <div>
                        <Text size="xs" c="dimmed" fw={700}>
                            きっぷ
                        </Text>
                        <Text size="xl" fw={800} className={styles.fareValue}>
                            {formatYen(route.fare.ticket)}
                        </Text>
                    </div>
                </Group>
            </Group>
            <Stack gap="md" p="md">
                <RouteFlow route={route} />
                <DebugDetails route={route} />
            </Stack>
        </Paper>
    );
}

export function TokyoMetroTransferSearchPage({
    initialFrom,
    initialTo,
    initialMaximumOutsideTransferCount,
    initialIncludeInsideTransfers,
    initialOutsideTransferIds,
    initialRequiredOutsideTransferIds = noRequiredOutsideTransferIds,
    initialDurationLimitMs,
    queryError,
}: TokyoMetroTransferSearchPageProps) {
    const router = useRouter();
    const outsideTransfersId = useId();
    const [durationLimitMs, setDurationLimitMs] = useState<number | string>(initialDurationLimitMs);
    const [fromStationId, setFromStationId] = useState<string | null>(initialFrom);
    const [toStationId, setToStationId] = useState<string | null>(initialTo);
    const [maximumOutsideTransferCount, setMaximumOutsideTransferCount] = useState<number | null>(
        initialMaximumOutsideTransferCount,
    );
    const [outsideTransferIds, setOutsideTransferIds] = useState(initialOutsideTransferIds);
    const [requiredOutsideTransferIds, setRequiredOutsideTransferIds] = useState(initialRequiredOutsideTransferIds);
    const [formError, setFormError] = useState<string | null>(null);
    const [includeInsideTransfers, setIncludeInsideTransfers] = useState(initialIncludeInsideTransfers);
    const [searchError, setSearchError] = useState<string | null>(null);
    const [routes, setRoutes] = useState<RouteResult[] | null>(null);
    const [isSearchTruncated, setIsSearchTruncated] = useState(false);
    const [outsideTransferUpperBound, setOutsideTransferUpperBound] = useState(0);
    const [isSearching, setIsSearching] = useState(false);
    const [searchAttempt, setSearchAttempt] = useState(0);
    const [isPending, startTransition] = useTransition();

    useEffect(() => {
        setDurationLimitMs(initialDurationLimitMs);
        setFromStationId(initialFrom);
        setToStationId(initialTo);
        setMaximumOutsideTransferCount(initialMaximumOutsideTransferCount);
        setIncludeInsideTransfers(initialIncludeInsideTransfers);
        setOutsideTransferIds(initialOutsideTransferIds);
        setRequiredOutsideTransferIds(initialRequiredOutsideTransferIds);
        setFormError(null);
    }, [
        initialFrom,
        initialTo,
        initialMaximumOutsideTransferCount,
        initialIncludeInsideTransfers,
        initialOutsideTransferIds,
        initialRequiredOutsideTransferIds,
        initialDurationLimitMs,
    ]);

    // biome-ignore lint/correctness/useExhaustiveDependencies: 同一条件の送信でもWorkerを再起動する。
    useEffect(() => {
        if (initialFrom == null || initialTo == null) {
            setRoutes(null);
            setIsSearchTruncated(false);
            setSearchError(null);
            setIsSearching(false);
            return;
        }

        const worker = new Worker(new URL('../../lib/tokyometro-transfer-search/search.worker.ts', import.meta.url), {
            type: 'module',
        });
        const request: RouteSearchRequest = {
            originStationId: initialFrom,
            destinationStationId: initialTo,
            maximumOutsideTransferCount: initialMaximumOutsideTransferCount,
            includeInsideTransfers: initialIncludeInsideTransfers,
            outsideTransferIds: initialOutsideTransferIds,
            requiredOutsideTransferIds: initialRequiredOutsideTransferIds,
            durationLimitMs: initialDurationLimitMs,
        };

        setRoutes(null);
        setIsSearchTruncated(false);
        setSearchError(null);
        setIsSearching(true);

        worker.onmessage = ({ data }: MessageEvent<RouteSearchResponse>) => {
            if (data.status === 'success') {
                setRoutes(data.routes);
                setIsSearchTruncated(data.truncated);
                setOutsideTransferUpperBound(data.outsideTransferUpperBound);
            } else {
                setSearchError(data.message);
            }

            setIsSearching(false);
            worker.terminate();
        };
        worker.onerror = () => {
            setSearchError('経路検索に失敗しました');
            setIsSearching(false);
            worker.terminate();
        };
        worker.postMessage(request);

        return () => {
            worker.terminate();
        };
    }, [
        initialFrom,
        initialTo,
        initialMaximumOutsideTransferCount,
        initialIncludeInsideTransfers,
        initialOutsideTransferIds,
        initialRequiredOutsideTransferIds,
        initialDurationLimitMs,
        searchAttempt,
    ]);

    const areAllOutsideTransfersSelected = outsideTransferIds.length === allOutsideTransferIds.length;

    function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        const submittedDurationLimitMs = Number(durationLimitMs);
        const formResult = parseTokyoMetroTransferSearchForm({
            durationLimitMs: submittedDurationLimitMs,
            stations: { fromStationId, toStationId },
            outsideTransferIds,
            requiredOutsideTransferIds,
            maximumOutsideTransferCount,
        });
        if (formResult.error != null) {
            setFormError(formResult.error);
            return;
        }

        setFormError(null);
        if (
            submittedDurationLimitMs === initialDurationLimitMs &&
            fromStationId === initialFrom &&
            toStationId === initialTo &&
            maximumOutsideTransferCount === initialMaximumOutsideTransferCount &&
            includeInsideTransfers === initialIncludeInsideTransfers &&
            outsideTransferIds.length === initialOutsideTransferIds.length &&
            outsideTransferIds.every((id) => initialOutsideTransferIds.includes(id)) &&
            requiredOutsideTransferIds.length === initialRequiredOutsideTransferIds.length &&
            requiredOutsideTransferIds.every((id) => initialRequiredOutsideTransferIds.includes(id))
        ) {
            setSearchAttempt((attempt) => attempt + 1);
            return;
        }

        const query = new URLSearchParams({
            from: formResult.data.stations.fromStationId,
            to: formResult.data.stations.toStationId,
        });

        if (maximumOutsideTransferCount != null) {
            query.set('maxOutsideTransfers', String(maximumOutsideTransferCount));
        }

        if (submittedDurationLimitMs !== SEARCH_DURATION_LIMIT_MS) {
            query.set('durationLimitMs', String(submittedDurationLimitMs));
        }

        if (!includeInsideTransfers) {
            query.set('includeInsideTransfers', 'false');
        }

        if (outsideTransferIds.length !== allOutsideTransferIds.length) {
            query.set(
                'outsideTransfers',
                allOutsideTransferIds.filter((id) => outsideTransferIds.includes(id)).join(','),
            );
        }

        if (requiredOutsideTransferIds.length > 0) {
            query.set(
                'requiredOutsideTransfers',
                allOutsideTransferIds.filter((id) => requiredOutsideTransferIds.includes(id)).join(','),
            );
        }

        startTransition(() => {
            router.push(`/tools/tokyometro-transfer-search?${query.toString()}`);
        });
    }

    let truncatedSearchMessage = `最大回数は未確定です（上限${outsideTransferUpperBound}回）。`;

    if (routes?.[0] != null) {
        if (routes[0].outsideTransferCount === outsideTransferUpperBound) {
            truncatedSearchMessage = `最大改札外乗換回数は${outsideTransferUpperBound}回で確定しています。候補の順位は未確定です。`;
        } else {
            truncatedSearchMessage = `見つかった最大は${routes[0].outsideTransferCount}回です。最大回数は未確定です（上限${outsideTransferUpperBound}回）。`;
        }
    }

    return (
        <SiteSubpageFrame
            items={['tools', { label: '東京メトロ 改札外乗換検索' }]}
            title="東京メトロ 改札外乗換検索"
            description="東京メトロの改札外乗換を最大化するルートを検索する"
            pageSize="xl"
        >
            <Stack gap="xl">
                <Paper component="section" p={{ base: 'md', sm: 'xl' }} radius="sm" className={styles.searchPanel}>
                    <form onSubmit={handleSubmit}>
                        <Stack gap="lg">
                            <div>
                                <Title order={2} size="h3">
                                    乗車区間を指定
                                </Title>
                            </div>
                            <div className={styles.searchFields}>
                                <Select
                                    comboboxProps={{ radius: 'sm' }}
                                    styles={{ option: { borderRadius: 'var(--mantine-radius-sm)' } }}
                                    labelProps={{ fw: 500 }}
                                    radius="sm"
                                    label="乗車駅"
                                    placeholder="駅名または路線名で検索"
                                    data={stationOptions}
                                    filter={filterStationOptions}
                                    value={fromStationId}
                                    onChange={setFromStationId}
                                    searchable
                                    clearable
                                    clearButtonProps={{ style: { borderRadius: 'var(--mantine-radius-sm)' } }}
                                    nothingFoundMessage="該当する駅がありません"
                                />
                                <Button
                                    className={styles.reverseButton}
                                    aria-label="発着逆転"
                                    radius="sm"
                                    type="button"
                                    variant="default"
                                    leftSection={
                                        <ArrowsLeftRightIcon
                                            className={styles.reverseIcon}
                                            size={18}
                                            aria-hidden="true"
                                            focusable="false"
                                        />
                                    }
                                    onClick={() => {
                                        setFromStationId(toStationId);
                                        setToStationId(fromStationId);
                                    }}
                                >
                                    発着逆転
                                </Button>
                                <Select
                                    comboboxProps={{ radius: 'sm' }}
                                    styles={{ option: { borderRadius: 'var(--mantine-radius-sm)' } }}
                                    labelProps={{ fw: 500 }}
                                    radius="sm"
                                    label="降車駅"
                                    placeholder="駅名または路線名で検索"
                                    data={stationOptions}
                                    filter={filterStationOptions}
                                    value={toStationId}
                                    onChange={setToStationId}
                                    searchable
                                    clearable
                                    clearButtonProps={{ style: { borderRadius: 'var(--mantine-radius-sm)' } }}
                                    nothingFoundMessage="該当する駅がありません"
                                />
                                <Select
                                    comboboxProps={{ radius: 'sm' }}
                                    styles={{ option: { borderRadius: 'var(--mantine-radius-sm)' } }}
                                    labelProps={{ fw: 500 }}
                                    radius="sm"
                                    label="最大改札外乗換回数"
                                    data={maximumOutsideTransferCountOptions}
                                    value={
                                        maximumOutsideTransferCount == null
                                            ? unspecifiedMaximumOutsideTransferCount
                                            : String(maximumOutsideTransferCount)
                                    }
                                    onChange={(value) => {
                                        setMaximumOutsideTransferCount(
                                            value == null || value === unspecifiedMaximumOutsideTransferCount
                                                ? null
                                                : Number(value),
                                        );
                                    }}
                                    allowDeselect={false}
                                />
                            </div>
                            <Text size="xs" c="dimmed">
                                最大回数は改札外乗換にのみ適用します。改札内乗換を含める場合、その回数は制限しません。
                            </Text>
                            <Switch
                                label="改札内乗換を含める"
                                checked={includeInsideTransfers}
                                onChange={(event) => setIncludeInsideTransfers(event.currentTarget.checked)}
                            />
                            <Accordion variant="contained" radius="sm">
                                <Accordion.Item value="details">
                                    <Accordion.Control>詳細指定</Accordion.Control>
                                    <Accordion.Panel>
                                        <NumberInput
                                            label="探索時間（ミリ秒）"
                                            description="正の整数で指定してください。訪問数の上限に達すると、指定時間より早く探索を終了する場合があります。"
                                            value={durationLimitMs}
                                            onChange={setDurationLimitMs}
                                            clampBehavior="none"
                                            radius="sm"
                                            mb="lg"
                                        />
                                        <Input.Wrapper
                                            id={outsideTransfersId}
                                            label="利用する改札外乗換駅"
                                            labelElement="div"
                                            description="利用する駅を1つ以上選択してください。選択を外しても通過や改札内乗換は制限しません。"
                                            role="group"
                                            aria-labelledby={`${outsideTransfersId}-label`}
                                            aria-describedby={`${outsideTransfersId}-description ${outsideTransfersId}-required-description`}
                                        >
                                            <Text
                                                id={`${outsideTransfersId}-required-description`}
                                                size="xs"
                                                c="dimmed"
                                            >
                                                必須にした全地点で改札外乗換する経路を検索します。通過や改札内乗換は含みません。最大回数は必須駅の数以上にしてください。利用を外すと、その駅の必須指定も解除します。
                                            </Text>
                                            <Group justify="flex-end" mt="sm">
                                                <Button
                                                    type="button"
                                                    variant="default"
                                                    size="xs"
                                                    radius="sm"
                                                    onClick={() => {
                                                        setOutsideTransferIds(
                                                            areAllOutsideTransfersSelected ? [] : allOutsideTransferIds,
                                                        );
                                                        if (areAllOutsideTransfersSelected) {
                                                            setRequiredOutsideTransferIds([]);
                                                        }
                                                    }}
                                                >
                                                    {areAllOutsideTransfersSelected ? '全解除' : '全選択'}
                                                </Button>
                                            </Group>
                                            <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="sm" mt="sm">
                                                {outsideTransferOptions.map((option) => (
                                                    <Stack key={option.value} gap="xs">
                                                        <Checkbox
                                                            value={option.value}
                                                            label={option.label}
                                                            checked={outsideTransferIds.includes(option.value)}
                                                            onChange={(event) => {
                                                                const checked = event.currentTarget.checked;
                                                                setOutsideTransferIds((ids) =>
                                                                    checked
                                                                        ? [...ids, option.value]
                                                                        : ids.filter((id) => id !== option.value),
                                                                );
                                                                // 利用を外した駅の必須指定も解除し、操作による矛盾を防ぐ。
                                                                if (!checked) {
                                                                    setRequiredOutsideTransferIds((ids) =>
                                                                        ids.filter((id) => id !== option.value),
                                                                    );
                                                                }
                                                            }}
                                                        />
                                                        <Box pl="lg">
                                                            <Checkbox
                                                                value={option.value}
                                                                label="必須"
                                                                aria-label={`${option.label}での改札外乗換を必須にする`}
                                                                checked={requiredOutsideTransferIds.includes(
                                                                    option.value,
                                                                )}
                                                                disabled={!outsideTransferIds.includes(option.value)}
                                                                onChange={(event) => {
                                                                    const checked = event.currentTarget.checked;
                                                                    setRequiredOutsideTransferIds((ids) =>
                                                                        checked
                                                                            ? [...ids, option.value]
                                                                            : ids.filter((id) => id !== option.value),
                                                                    );
                                                                }}
                                                            />
                                                        </Box>
                                                    </Stack>
                                                ))}
                                            </SimpleGrid>
                                        </Input.Wrapper>
                                    </Accordion.Panel>
                                </Accordion.Item>
                            </Accordion>
                            <Group justify="space-between" align="end" gap="md">
                                <Text size="xs" c="dimmed">
                                    営業キロ・運賃は2026/09/29時点の情報
                                </Text>
                                <Button
                                    radius="sm"
                                    type="submit"
                                    color="dark"
                                    loading={isPending || isSearching}
                                    px="xl"
                                >
                                    検索
                                </Button>
                            </Group>
                        </Stack>
                    </form>
                </Paper>

                {formError != null || queryError != null || searchError != null ? (
                    <Alert radius="sm" color="#fa5252" variant="light" title="入力を確認してください">
                        {formError ?? queryError ?? searchError}
                    </Alert>
                ) : null}

                {isSearching ? (
                    <Paper withBorder p="xl" radius="sm" role="status">
                        <Text ta="center" fw={700}>
                            上位経路を検索しています
                        </Text>
                    </Paper>
                ) : null}

                {isSearchTruncated ? (
                    <Alert radius="sm" color="#fab005" variant="light" title="探索上限に達しました">
                        <Text size="sm">表示中の候補は探索済み範囲の結果です。</Text>
                        <Text size="sm">{truncatedSearchMessage}</Text>
                    </Alert>
                ) : null}

                {routes != null ? (
                    <section aria-labelledby="search-results-title">
                        <Stack gap="lg">
                            <Group justify="space-between" align="end">
                                <div>
                                    <Title id="search-results-title" order={2} size="h3">
                                        検索結果
                                    </Title>
                                </div>
                                <Text fw={700}>改札外乗換回数の上位 {routes.length.toLocaleString('ja-JP')}件</Text>
                            </Group>
                            <Divider />

                            {routes.length === 0 ? (
                                <Paper withBorder p="xl" radius="sm">
                                    <Text ta="center" fw={700}>
                                        {isSearchTruncated
                                            ? '探索上限内では改札外乗換の候補を確認できませんでした'
                                            : '改札外乗換のルートを構成できません'}
                                    </Text>
                                </Paper>
                            ) : (
                                <Stack gap="lg">
                                    {routes.map((route, index) => (
                                        <RouteCard key={route.key} route={route} routeNumber={index + 1} />
                                    ))}
                                </Stack>
                            )}
                        </Stack>
                    </section>
                ) : null}
            </Stack>
        </SiteSubpageFrame>
    );
}
