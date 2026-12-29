'use strict';
/* Botón "Ver / Ocultar" en todos los campos de contraseña (entrar, crear cuenta, cambiar contraseña, administración). */
(function () {
  function envolver(input) {
    if (input.dataset.verClave) return;
    input.dataset.verClave = '1';
    const caja = document.createElement('div');
    caja.className = 'pass-fila';
    caja.style.marginTop = input.style.marginTop || '';
    input.style.marginTop = '0';
    input.parentNode.insertBefore(caja, input);
    caja.appendChild(input);
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pass-ver'; b.textContent = 'Ver';
    b.setAttribute('aria-label', 'Mostrar contraseña');
    b.addEventListener('click', () => {
      const ver = input.type === 'password';
      input.type = ver ? 'text' : 'password';
      b.textContent = ver ? 'Ocultar' : 'Ver';
      b.setAttribute('aria-label', ver ? 'Ocultar contraseña' : 'Mostrar contraseña');
      input.focus();
    });
    caja.appendChild(b);
  }
  document.querySelectorAll('input[type=password]').forEach(envolver);
})();
