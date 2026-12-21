(function () {
  'use strict';
  var DESTINO_AUTORIZADO = 'https://tempus-mu-three.vercel.app/';
  var btn = document.getElementById('btn-tentar');
  if (!btn) return;
  btn.addEventListener('click', function () {
    window.location.assign(DESTINO_AUTORIZADO);
  });
})();
