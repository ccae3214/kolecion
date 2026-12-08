"use client";

import { Fragment } from 'react';
import styles from './HrManagement.module.css';

// 和系統管理列表同一套版面：寬螢幕顯示表格，手機與平板（1024px 以下）改成卡片列表，欄位不會被切掉。
// columns：{ label, cell(row), cardCell(row), as: 'title' | 'badge' | 'body', wide, cardOnly, nowrap }
// 'body' 放按鈕或長內容，展開卡片後才顯示（放在 summary 裡點按鈕會連帶收合卡片）。
export default function HrRecordTable({ columns, rows, rowKey = row => row.id, actions, cardActions = actions, expanded, wrapClassName = styles.tableWrap }) {
  const tableColumns = columns.filter(column => !column.cardOnly);
  const title = columns.find(column => column.as === 'title');
  const badge = columns.find(column => column.as === 'badge');
  const body = columns.filter(column => column.as === 'body');
  const fields = columns.filter(column => !column.as);
  const value = (column, row) => (column.cardCell || column.cell)(row);
  const field = (column, row) => <span className={styles.mobileRecordField} key={column.label} style={column.wide ? { gridColumn: '1 / -1' } : undefined}><span className={styles.mobileRecordLabel}>{column.label}</span><span className={styles.mobileRecordValue}>{value(column, row)}</span></span>;

  return <>
    <div className={`${wrapClassName} ${styles.desktopRecordTable} ${actions ? '' : styles.plainLast}`}><table>
      <thead><tr>{tableColumns.map(column => <th key={column.label}>{column.label}</th>)}{actions && <th>操作</th>}</tr></thead>
      <tbody>{rows.map(row => { const detail = expanded?.(row); return <Fragment key={rowKey(row)}>
        <tr>{tableColumns.map(column => <td key={column.label} style={column.nowrap ? { whiteSpace: 'nowrap' } : undefined}>{column.cell(row)}</td>)}{actions && <td><div className={styles.rowActions}>{actions(row)}</div></td>}</tr>
        {detail && <tr><td colSpan={tableColumns.length + (actions ? 1 : 0)} style={{ position: 'static', boxShadow: 'none', background: '#fafbfb' }}>{detail}</td></tr>}
      </Fragment>; })}</tbody>
    </table></div>
    <ul className={styles.mobileRecords}>{rows.map(row => {
      const detail = expanded?.(row);
      const collapsible = Boolean(cardActions || body.length);
      const summary = <>
        <span className={styles.mobileRecordHeader}><span className={styles.mobileRecordName}>{value(title, row)}</span>{badge && value(badge, row)}{collapsible && <span aria-hidden="true" className={styles.mobileDisclosureIcon}>⌄</span>}</span>
        <span className={styles.mobileRecordDetails}>{fields.map(column => field(column, row))}</span>
      </>;
      return <li className={styles.mobileRecordItem} key={rowKey(row)}>
        {collapsible ? <details className={styles.mobileRecordCard}>
          <summary className={styles.mobileRecordSummary}>{summary}</summary>
          {body.length > 0 && <div className={styles.mobileRecordDetails}>{body.map(column => field({ ...column, wide: true }, row))}</div>}
          {cardActions && <div className={styles.mobileRecordActions}>{cardActions(row)}</div>}
          {detail}
        </details> : <div className={styles.mobileRecordCard}>{summary}</div>}
      </li>;
    })}</ul>
  </>;
}
