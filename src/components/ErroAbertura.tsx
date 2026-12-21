import { Component, type ReactNode } from 'react';
import { TelaAbertura } from './TelaAbertura';

export class ErroAbertura extends Component<{ children: ReactNode }, { falhou: boolean }> {
  state = { falhou: false };
  static getDerivedStateFromError() { return { falhou: true }; }
  render() { return this.state.falhou ? <TelaAbertura falhou /> : this.props.children; }
}
