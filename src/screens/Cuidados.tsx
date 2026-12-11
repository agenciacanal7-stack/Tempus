import { AguaCard, RemediosCard, OutrosCuidadosCard } from '../components/Cuidados';

export function CuidadosTela() {
  return (
    <>
      <div>
        <h1 className="title">Cuidados</h1>
        <div className="muted">Cuidar de você também é tarefa. Uma coisa de cada vez.</div>
      </div>
      <div className="grid2">
        <AguaCard />
        <RemediosCard />
      </div>
      <OutrosCuidadosCard />
    </>
  );
}
