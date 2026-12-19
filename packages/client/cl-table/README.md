# @buydy/cl-table

Flexible table component for Buydy web applications.

## Installation

```bash
yarn add @buydy/cl-table
```

## Usage

```javascript
import { Table } from '@buydy/cl-table';

function MyComponent() {
  const columns = [
    { key: 'name', label: 'Name', align: 'left' },
    { key: 'age', label: 'Age', align: 'center' },
    { 
      key: 'score', 
      label: 'Score', 
      align: 'center',
      render: (value) => `${value}%`
    }
  ];

  const data = [
    { id: 1, name: 'John', age: 30, score: 85 },
    { id: 2, name: 'Jane', age: 25, score: 92 }
  ];

  const getCellClassName = (row, column, value) => {
    if (column.key === 'score') {
      return value >= 90 ? 'bg-green-500 text-white' : 'bg-yellow-300';
    }
    return '';
  };

  return (
    <Table
      columns={columns}
      data={data}
      getCellClassName={getCellClassName}
      stickyFirstColumn={true}
    />
  );
}
```

## Props

### Required Props

- `columns`: Array of column definitions
  ```javascript
  {
    key: string,           // Data key or unique identifier
    label: string,         // Column header text
    align?: 'left' | 'center' | 'right',  // Text alignment (default: 'left')
    render?: (value, row) => ReactNode,   // Custom renderer
    getTooltip?: (row, value) => string   // Tooltip text
  }
  ```

- `data`: Array of row objects
  - Each row should have a unique `id` property or will use index as fallback

### Optional Props

- `getCellClassName`: Function to determine cell CSS classes
  ```javascript
  (row, column, value) => string
  ```

- `getCellValue`: Function to extract cell value (if not using row[column.key])
  ```javascript
  (row, column) => any
  ```

- `onCellClick`: Click handler for cells
  ```javascript
  (row, column, value) => void
  ```

- `stickyFirstColumn`: Whether to make first column sticky on horizontal scroll
  - Default: `false`

- `className`: Additional CSS classes for the table container

## Column Configuration

### Basic Column
```javascript
{ key: 'name', label: 'Name' }
```

### Column with Alignment
```javascript
{ key: 'score', label: 'Score', align: 'center' }
```

### Column with Custom Renderer
```javascript
{
  key: 'price',
  label: 'Price',
  render: (value) => `$${value.toFixed(2)}`
}
```

### Column with Tooltip
```javascript
{
  key: 'percentile',
  label: 'Percentile',
  getTooltip: (row, value) => `Raw: ${row.raw}\nPercentile: ${value}%`
}
```

## Examples

### Heatmap Table with Color Coding

```javascript
const getPercentileColor = (percentile, threshold = 0) => {
  if (percentile === null || percentile === undefined) return 'bg-gray-100';
  if (percentile < threshold) return 'bg-gray-300';
  if (percentile >= 0.8) return 'bg-green-500 text-white';
  if (percentile >= 0.6) return 'bg-green-300';
  if (percentile >= 0.4) return 'bg-yellow-300';
  if (percentile >= 0.2) return 'bg-orange-300';
  return 'bg-red-300';
};

<Table
  columns={metricColumns}
  data={companies}
  getCellClassName={(row, column, value) => {
    if (column.key.startsWith('metric_')) {
      return getPercentileColor(value, threshold);
    }
    return '';
  }}
  stickyFirstColumn={true}
/>
```

### Interactive Table

```javascript
<Table
  columns={columns}
  data={data}
  onCellClick={(row, column, value) => {
    console.log('Clicked:', { row, column, value });
  }}
  getCellClassName={(row, column) => {
    return column.key === 'action' ? 'cursor-pointer hover:bg-blue-50' : '';
  }}
/>
```

## GroupedMetricTable (two-level rows)

Use `GroupedMetricTable` when you need **expandable group rows** with **child rows** beneath them (e.g. label groups → ETF symbols). It is an isolated sibling of `Table` — same column contract and shared cell/sticky primitives, but different row DOM and ARIA semantics.

**Sorting is host-owned in v1:** supply ordered `groups` and ordered `children`. Do not embed domain semantics (ETF labels, percentile colors) inside `cl-table`.

```javascript
import { GroupedMetricTable } from '@buydy/cl-table';

const groups = [
  {
    id: 'water',
    label: 'Water',
    subtitle: '3 funds',
    expenseRatio: 0.0042, // group-level values via getCellValue
    children: [
      { id: 'water:PHO', symbol: 'PHO', expenseRatio: 0.006, percentile: 0.72 },
      { id: 'water:FIW', symbol: 'FIW', expenseRatio: 0.004, percentile: 0.41 },
    ],
  },
];

<GroupedMetricTable
  columns={[
    { key: 'label', label: 'Label / Fund', align: 'left' },
    { key: 'expenseRatio', label: 'Expense ratio', align: 'center' },
  ]}
  groups={groups}
  expandedGroupIds={expandedIds}
  onExpandedGroupIdsChange={setExpandedIds}
  renderGroupLabelCell={(group) => (
    <span className="font-semibold">{group.label}</span>
  )}
  renderLeafLabelCell={(leaf) => (
    <span className="pl-6">{leaf.symbol}</span>
  )}
  getCellValue={(row, column, _value, { rowKind }) =>
    rowKind === 'group' ? row[column.key] : row[column.key]
  }
  renderGroupMetricCell={(group, column) => group[column.key]}
  renderLeafMetricCell={(leaf, column) => leaf[column.key]}
  stickyFirstColumn
  stickyHeader
/>
```

### GroupedMetricTable props

| Prop | Description |
|---|---|
| `columns` | Same shape as `Table` columns |
| `groups` | `{ id, label?, subtitle?, children?: [] }` — stable group ids |
| `expandedGroupIds` | Controlled `Set` or array of expanded group ids |
| `onExpandedGroupIdsChange` | `(ids: Set<string>) => void` |
| `renderGroupLabelCell` | First-column renderer for group rows |
| `renderLeafLabelCell` | First-column renderer for child rows |
| `renderGroupMetricCell` | Metric cell renderer for group rows |
| `renderLeafMetricCell` | Metric cell renderer for child rows |
| `getCellValue` | `(row, column, value, { rowKind, groupId }) => unknown` |
| `getCellClassName` | Optional cell classes; receives `{ rowKind, groupId }` |
| `stickyFirstColumn` / `stickyHeader` | Sticky layout (default first column sticky) |
| `emptyState` | Shown when `groups.length === 0` |
| `getRowRef` / `focusedRowId` | Scroll/focus helpers for child rows |

Group toggle buttons include `aria-expanded` and keyboard activation via native `<button>`.

## Features

- Responsive design with horizontal scroll
- Sticky column support for first column
- Customizable cell rendering
- Dynamic cell styling based on data
- Hover states for rows
- Empty state handling
- Tooltip support
- Click handling
- Flexible column configuration
- **GroupedMetricTable** for expandable two-level metric grids

