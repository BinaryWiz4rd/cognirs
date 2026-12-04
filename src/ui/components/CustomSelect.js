/**
 * Accessible custom dropdown that progressively enhances a native <select>.
 *
 * The native element stays in the DOM (hidden) as the source of truth, so
 * `select.value`, `change` events and form logic keep working unchanged.
 * Options may carry a `data-desc` attribute that is rendered as a wrapping
 * secondary line, so long descriptions are always fully readable.
 */

const CHECK_SVG = `<svg class="cselect__check" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 7.5l3 3 6-7" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const CHEVRON_SVG = `<svg class="cselect__chevron" width="12" height="8" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1l5 5 5-5" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

let uid = 0;

export function enhanceSelect(select) {
    const id        = `cselect-${++uid}`;
    const listId    = `${id}-list`;
    const wrapper   = document.createElement('div');
    wrapper.className = 'cselect';

    select.classList.add('cselect__native');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    select.parentNode.insertBefore(wrapper, select);
    wrapper.appendChild(select);

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'cselect__trigger';
    trigger.id = id;
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', listId);

    const list = document.createElement('ul');
    list.className = 'cselect__list';
    list.id = listId;
    list.setAttribute('role', 'listbox');
    list.tabIndex = -1;
    list.hidden = true;

    wrapper.append(trigger, list);

    const labelEl = select.id ? document.querySelector(`label[for="${select.id}"]`) : null;
    if (labelEl) {
        labelEl.addEventListener('click', (e) => { e.preventDefault(); trigger.focus(); });
        if (!labelEl.id) labelEl.id = `${id}-label`;
        trigger.setAttribute('aria-labelledby', labelEl.id);
        list.setAttribute('aria-labelledby', labelEl.id);
    }

    let activeIndex = -1;
    let isOpen = false;

    const options = () => [...select.options].map((o, i) => ({
        index: i,
        value: o.value,
        label: o.textContent.trim().replace(/\s+/g, ' '),
        desc:  o.dataset.desc ?? '',
        disabled: o.disabled,
    }));

    const renderOption = (o) => `
      <li class="cselect__option" role="option" id="${id}-opt-${o.index}" data-index="${o.index}"
          aria-selected="${o.index === select.selectedIndex}"${o.disabled ? ' aria-disabled="true"' : ''}>
        <span class="cselect__text">
          <span class="cselect__label">${escapeHtml(o.label)}</span>
          ${o.desc ? `<span class="cselect__desc">${escapeHtml(o.desc)}</span>` : ''}
        </span>
        ${CHECK_SVG}
      </li>`;

    const setActive = (index, scroll = true) => {
        activeIndex = index;
        list.querySelectorAll('.cselect__option').forEach(el => {
            const on = Number(el.dataset.index) === index;
            el.classList.toggle('is-active', on);
            if (on) {
                trigger.setAttribute('aria-activedescendant', el.id);
                if (scroll && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
            }
        });
    };

    const refresh = () => {
        const opts = options();
        const cur  = opts[select.selectedIndex] ?? opts[0];
        trigger.innerHTML = `
          <span class="cselect__text">
            <span class="cselect__label">${escapeHtml(cur?.label ?? '')}</span>
            ${cur?.desc ? `<span class="cselect__desc">${escapeHtml(cur.desc)}</span>` : ''}
          </span>
          ${CHEVRON_SVG}`;
        list.innerHTML = opts.map(renderOption).join('');
        trigger.disabled = select.disabled;
        wrapper.classList.toggle('is-disabled', select.disabled);
        if (isOpen) setActive(activeIndex, false);
    };

    const open = () => {
        if (isOpen || select.disabled) return;
        isOpen = true;
        list.hidden = false;
        wrapper.classList.add('is-open');
        trigger.setAttribute('aria-expanded', 'true');

        // flip upward if there is not enough room below
        const rect = trigger.getBoundingClientRect();
        const need = Math.min(list.scrollHeight, 280) + 12;
        const below = window.innerHeight - rect.bottom;
        wrapper.classList.toggle('cselect--up', below < need && rect.top > below);

        setActive(select.selectedIndex);
        document.addEventListener('pointerdown', onOutside, true);
    };

    const close = () => {
        if (!isOpen) return;
        isOpen = false;
        list.hidden = true;
        wrapper.classList.remove('is-open', 'cselect--up');
        trigger.setAttribute('aria-expanded', 'false');
        trigger.removeAttribute('aria-activedescendant');
        document.removeEventListener('pointerdown', onOutside, true);
    };

    function onOutside(e) {
        if (!wrapper.contains(e.target)) close();
    }

    const choose = (index) => {
        const opt = select.options[index];
        if (!opt || opt.disabled) return;
        const changed = select.selectedIndex !== index;
        select.selectedIndex = index;
        refresh();
        close();
        trigger.focus();
        if (changed) select.dispatchEvent(new Event('change', { bubbles: true }));
    };

    const move = (dir) => {
        const opts = options();
        let i = activeIndex;
        do { i += dir; } while (opts[i]?.disabled);
        if (i >= 0 && i < opts.length) setActive(i);
    };

    trigger.addEventListener('click', () => (isOpen ? close() : open()));

    trigger.addEventListener('keydown', (e) => {
        switch (e.key) {
            case 'ArrowDown': e.preventDefault(); if (!isOpen) open(); else move(1); break;
            case 'ArrowUp':   e.preventDefault(); if (!isOpen) open(); else move(-1); break;
            case 'Home':      if (isOpen) { e.preventDefault(); setActive(0); } break;
            case 'End':       if (isOpen) { e.preventDefault(); setActive(select.options.length - 1); } break;
            case 'Enter':
            case ' ':
                e.preventDefault();
                if (isOpen) choose(activeIndex); else open();
                break;
            case 'Escape': if (isOpen) { e.preventDefault(); close(); } break;
            case 'Tab': close(); break;
            default: break;
        }
    });

    list.addEventListener('mousemove', (e) => {
        const li = e.target.closest('.cselect__option');
        if (li) {
            const idx = Number(li.dataset.index);
            if (idx !== activeIndex) setActive(idx, false);
        }
    });

    list.addEventListener('click', (e) => {
        const li = e.target.closest('.cselect__option');
        if (li) choose(Number(li.dataset.index));
    });

    refresh();

    return {
        refresh,
        close,
        destroy() {
            close();
            document.removeEventListener('pointerdown', onOutside, true);
        },
    };
}
