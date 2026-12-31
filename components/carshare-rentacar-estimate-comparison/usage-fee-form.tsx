import { NumberInput, Radio, Select, Stack, Text } from '@mantine/core';
import { numberInputProps } from '@/components/carshare-rentacar-estimate-comparison/number-input-props';
import type { ComparisonEntry, ComparisonEntryChanges } from '@/components/carshare-rentacar-estimate-comparison/types';
import type { TimesCarStage } from '@/lib/carshare-rentacar-estimate-comparison/service-estimate';

interface UsageFeeFormProps {
  entry: ComparisonEntry;
  onChange: (values: ComparisonEntryChanges) => void;
}

export function UsageFeeForm({ entry, onChange }: UsageFeeFormProps) {
  const { service: serviceId, allDistance, timesCarStage } = entry;
  return (
    <>
      <NumberInput
        {...numberInputProps}
        label={serviceId === 'timesCar' ? 'カーシェア利用料金(円)' : 'レンタカー利用料金(円)'}
        description="距離料金・燃料代を除く料金"
        placeholder={serviceId === 'timesCar' ? '例: 5500' : '例: 6072'}
        value={entry.usageFee}
        onChange={(value) => onChange({ usageFee: value })}
      />
      {serviceId === 'timesCar' ? (
        <>
          <Radio.Group
            label="距離料金"
            value={allDistance ? 'all' : 'after20'}
            onChange={(value) => onChange({ allDistance: value === 'all' })}
          >
            <Stack gap="xs" mt="xs">
              <Radio value="after20" label="通常利用: 20kmを超えた分だけ20円/km" />
              <Radio value="all" label="ナイトパック等: 利用開始時から20円/km" />
            </Stack>
          </Radio.Group>
          <Select
            label="タイムズカープログラムのステージ"
            description="距離料金から割り引きます。ナイトパック等は割引の対象外です。"
            allowDeselect={false}
            value={timesCarStage}
            onChange={(value) => {
              if (value) onChange({ timesCarStage: value as TimesCarStage });
            }}
            data={[
              { value: '1-2', label: 'ステージ1・2（割引なし）' },
              { value: '3', label: 'ステージ3（最大300円割引）' },
              { value: '4', label: 'ステージ4（最大1,000円割引）' },
            ]}
          />
        </>
      ) : (
        <Text size="sm" c="dimmed">
          共通の走行距離・ガソリン単価・燃費から燃料代を加算します。
        </Text>
      )}
    </>
  );
}
