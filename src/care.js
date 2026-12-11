import { useEffect, useState } from 'react';
import { useTempus } from './store';
import { notify, once } from './notify';
import { pushOn } from './push';
const dayKey = () => `tempus.cuidados.${new Date().toDateString()}`;
const times = (s) => s.split(',').map((x) => x.trim()).filter((x) => /^\d{1,2}:\d{2}$/.test(x));
const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
// Lembretes de água, remédio e comida.
export function useCare() {
    if (!localStorage.getItem('tempus.agua'))
        localStorage.setItem('tempus.agua', String(Date.now()));
    const { settings, addXp } = useTempus();
    const [tick, setTick] = useState(0);
    useEffect(() => { const id = setInterval(() => setTick((t) => t + 1), 30000); return () => clearInterval(id); }, []);
    const checked = JSON.parse(localStorage.getItem(dayKey()) || '[]');
    const snoozeUntil = Number(localStorage.getItem('tempus.cuidados.soneca') || 0);
    const now = nowHM();
    let pending = null;
    if (Date.now() >= snoozeUntil) {
        for (const t of times(settings.meds_times))
            if (t <= now && !checked.includes(`remedio-${t}`)) {
                pending = { kind: `remedio-${t}`, text: 'Hora do remédio.', doneLabel: 'Tomei' };
                break;
            }
        if (!pending)
            for (const t of times(settings.meal_times))
                if (t <= now && !checked.includes(`comida-${t}`)) {
                    pending = { kind: `comida-${t}`, text: 'Hora de comer alguma coisa.', doneLabel: 'Comi' };
                    break;
                }
        if (!pending && settings.water_every_min > 0) {
            const last = Number(localStorage.getItem('tempus.agua') || 0);
            if (Date.now() - last > settings.water_every_min * 60000)
                pending = { kind: 'agua', text: 'Hora de beber água.', doneLabel: 'Bebi' };
        }
    }
    useEffect(() => {
        if (pushOn())
            return;
        if (pending && pending.kind !== 'agua' && once(pending.kind))
            notify('Tempus', pending.text, pending.kind);
        if (pending?.kind === 'agua' && once(`agua-${Math.floor(Date.now() / (settings.water_every_min * 60000 || 1))}`))
            notify('Tempus', pending.text, 'agua');
    }, [pending?.kind, tick]);
    const done = async () => {
        if (!pending)
            return;
        if (pending.kind === 'agua')
            localStorage.setItem('tempus.agua', String(Date.now()));
        else
            localStorage.setItem(dayKey(), JSON.stringify([...checked, pending.kind]));
        await addXp(2, 'Me cuidei');
        setTick((t) => t + 1);
    };
    const snooze = () => { localStorage.setItem('tempus.cuidados.soneca', String(Date.now() + 15 * 60000)); setTick((t) => t + 1); };
    return { pending, done, snooze };
}
