interface Props {
  caption: string;
  head: readonly string[];
  /** A null cell reads "not measured". */
  rows: readonly (readonly (string | number | null)[])[];
}

/** The chart's values as a table that only screen readers see. */
export function A11yTable({ caption, head, rows }: Props) {
  return (
    <div className="sr-only">
    <table>
      <caption>{caption}</caption>
      <thead>
        <tr>
          {head.map((cell) => (
            <th key={cell} scope="col">
              {cell}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index}>
            {row.map((cell, column) => (column === 0 ? <th key={column} scope="row">{cell ?? "not measured"}</th> : <td key={column}>{cell ?? "not measured"}</td>))}
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}
