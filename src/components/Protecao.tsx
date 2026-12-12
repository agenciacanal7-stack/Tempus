// Se uma tela der erro, só ela mostra um aviso calmo; o resto do app continua funcionando.
import { Component, type ReactNode } from 'react';

type P = { children: ReactNode; nome?: string; silencioso?: boolean };
export class Protecao extends Component<P, { erro: boolean }> {
  state = { erro: false };
  static getDerivedStateFromError() { return { erro: true }; }
  componentDidCatch(e: unknown) { console.error('[Tempus] tela com erro', this.props.nome, e); }
  render() {
    if (!this.state.erro) return this.props.children;
    if (this.props.silencioso) return null;
    return (
      <section className="card col" role="alert" style={{ gap: 10, alignItems: 'flex-start' }}>
        <b>Essa parte tropeçou, mas o resto do Tempus está funcionando.</b>
        <span className="small muted">Nada do que você salvou se perdeu.</span>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn primary" onClick={() => this.setState({ erro: false })}>Tentar de novo</button>
          <button type="button" className="btn ghost" onClick={() => location.reload()}>Recarregar o app</button>
        </div>
      </section>
    );
  }
}
