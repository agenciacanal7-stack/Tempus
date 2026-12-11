import { Titulo } from '../components/Titulo';
import { AguaCard, RemediosCard, OutrosCuidadosCard } from '../components/Cuidados';

export function CuidadosTela() {
  return (
    <>
      <Titulo id="cuidados" />
      <div className="grid2">
        <AguaCard />
        <RemediosCard />
      </div>
      <OutrosCuidadosCard />
    </>
  );
}
