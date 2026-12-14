import { useTranslation } from 'react-i18next';
import { barWidth, formatPercent, formatValue, type TableResult } from '../lib/table';
import type { PluginConfig } from '../lib/types';

interface Props {
  config: PluginConfig;
  result: TableResult;
}

export function MetricTable({ config, result }: Props) {
  const { t } = useTranslation();
  const title = config.title || t('metric.defaultTitle');
  const empty = result.rows.length === 0;

  const renderValue = (value: number) => {
    const isNegative = value < 0;
    return (
      <span className={isNegative && config.negativeRed ? 'rt-neg' : undefined}>
        {formatValue(value, config.decimals, config.unit)}
      </span>
    );
  };

  return (
    <section className="rt">
      <header className="rt-head">
        <h2 className="rt-title" title={title}>
          {title}
        </h2>
        <span className="rt-base">
          {t('pivot.base')} <b>{result.baseLabel}</b>
        </span>
      </header>

      {empty ? (
        <div className="rt-empty">{t('metric.empty')}</div>
      ) : (
        <div className="rt-scroll">
          <table className="rt-table">
            <thead>
              <tr>
                <th className="rt-col-name">{t('metric.colName')}</th>
                <th className="rt-col-value">{t('pivot.summary')}</th>
                <th className="rt-col-ratio">{t('pivot.ratio')}</th>
              </tr>
            </thead>
            <tbody>
              {result.rows.map(row => (
                <tr key={row.id} className={row.isBase ? 'is-base' : undefined}>
                  <td className="rt-col-name">
                    <span className="rt-name" title={row.label}>
                      {row.label}
                    </span>
                  </td>
                  <td className="rt-col-value">{renderValue(row.value)}</td>
                  <td className="rt-col-ratio">
                    {config.showBar && (
                      <span className="rt-bar">
                        <i
                          style={{ width: `${barWidth(row.ratio)}%` }}
                          className={row.value < 0 ? 'is-neg' : undefined}
                        />
                      </span>
                    )}
                    <span className="rt-pct">{formatPercent(row.ratio, config.ratioDecimals)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
            {config.showTotal && (
              <tfoot>
                <tr>
                  <td className="rt-col-name">
                    <span className="rt-name">{t('pivot.total')}</span>
                  </td>
                  <td className="rt-col-value">{renderValue(result.total)}</td>
                  <td className="rt-col-ratio">
                    <span className="rt-pct">
                      {formatPercent(
                        result.baseValue !== 0 ? result.total / result.baseValue : null,
                        config.ratioDecimals,
                      )}
                    </span>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  );
}
