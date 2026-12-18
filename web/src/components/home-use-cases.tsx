import { Check } from "lucide-react";
import { ClientLogo } from "@/components/client-logo";
import { HOME_EXAMPLES } from "@/components/home-example-data";
import { TableScrollHint } from "@/components/table-scroll-hint";

type Example = (typeof HOME_EXAMPLES)[number];

export function FeaturedExample() {
  const example = HOME_EXAMPLES[0];
  return (
    <figure className="home-conversation">
      <figcaption className="home-conversation-header">
        <span className="flex items-center gap-2.5"><ClientLogo kind={example.clientKind} />{example.client}</span>
        <span className="home-example-label">Illustrative example</span>
      </figcaption>
      <p className="home-prompt">{example.prompt}</p>
      <p className="home-conversation-answer">{example.answer}</p>
      <ExampleResult example={example} />
    </figure>
  );
}

export function ExampleResult({ example }: { example: Example }) {
  return (
    <>
      <div className="home-tool-call" data-chat-step="tool"><span className="home-tool-check"><Check aria-hidden="true" className="size-3" /></span><code>{example.tool}</code></div>
      <div className={`home-table-scroll ${example.columns.length === 2 ? "home-table-fields" : ""}`} tabIndex={0} role="region" aria-label={`${example.label} example data, scrollable table`}>
        <table>
          <caption className="sr-only">Illustrative {example.label.toLowerCase()} response with sample data, not a live query.</caption>
          <thead><tr>{example.columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
          <tbody>{example.rows.map((row) => <tr key={row[0]} data-chat-step="row">{row.map((cell, index) => index === 0 ? <th scope="row" key={index}>{cell}</th> : <td key={index} className={cell.startsWith("+") ? "home-positive" : undefined}>{cell}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <TableScrollHint />
    </>
  );
}
