import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { mockControls } from '../lib/mock';

const STATES: { key: 'Config' | 'View' | 'FullScreen'; label: string }[] = [
  { key: 'Config', label: 'dev.config' },
  { key: 'View', label: 'dev.view' },
  { key: 'FullScreen', label: 'dev.fullscreen' },
];

/**
 * 仅本地预览时出现，用来模拟宿主状态。
 * 切片器已不再模拟 —— 真实宿主不会把切片器传给插件，筛选统一走配置面板。
 */
export function DevBar() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState(mockControls.state);

  useEffect(() => mockControls.subscribe(() => setState(mockControls.state)), []);

  return (
    <div className="devbar">
      {open && (
        <div className="devbar-panel">
          <div className="devbar-group">
            <em>{t('dev.state')}</em>
            {STATES.map(item => (
              <button
                key={item.key}
                type="button"
                className={state === item.key ? 'on' : ''}
                onClick={() => mockControls.setState(item.key)}
              >
                {t(item.label)}
              </button>
            ))}
          </div>
        </div>
      )}

      <button type="button" className="devbar-toggle" onClick={() => setOpen(!open)}>
        <span className="devbar-dot" />
        {t('dev.mock')}
        <span className="devbar-arrow">{open ? '▾' : '▴'}</span>
      </button>
    </div>
  );
}
