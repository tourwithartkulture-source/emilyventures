const menuButton=document.querySelector('.menu-toggle');
const nav=document.querySelector('.main-nav');
menuButton.addEventListener('click',()=>{const open=nav.classList.toggle('open');menuButton.setAttribute('aria-expanded',String(open));menuButton.setAttribute('aria-label',open?'Close navigation':'Open navigation');});
nav.querySelectorAll('a').forEach(link=>link.addEventListener('click',()=>{nav.classList.remove('open');menuButton.setAttribute('aria-expanded','false');}));
const modal=document.getElementById('booking-modal');
const closeModal=()=>{modal.classList.remove('open');modal.setAttribute('aria-hidden','true');};
document.querySelectorAll('[data-open-booking]').forEach(button=>button.addEventListener('click',()=>{modal.classList.add('open');modal.setAttribute('aria-hidden','false');modal.querySelector('input').focus();}));
document.querySelector('.modal-close').addEventListener('click',closeModal);
modal.addEventListener('click',event=>{if(event.target===modal)closeModal();});
document.addEventListener('keydown',event=>{if(event.key==='Escape')closeModal();});
document.getElementById('year').textContent=new Date().getFullYear();
document.querySelector('.search-toggle').addEventListener('click',()=>{document.querySelector('#trips').scrollIntoView({behavior:'smooth'});showToast('Explore the featured trip below.');});
function showToast(message){const toast=document.querySelector('.toast');toast.textContent=message;toast.classList.add('show');setTimeout(()=>toast.classList.remove('show'),2800);}
document.getElementById('booking-form').addEventListener('submit',event=>{event.preventDefault();const data=new FormData(event.currentTarget);const subject=encodeURIComponent('Coastal Escape trip enquiry');const body=encodeURIComponent(`Name: ${data.get('name')}\nEmail: ${data.get('email')}\nPreferred month: ${data.get('month')||'Not specified'}\nTravellers: ${data.get('travellers')}\nMessage: ${data.get('message')||'None'}`);window.location.href=`mailto:hello@emilyventures.example?subject=${subject}&body=${body}`;showToast('Your email app will open with the enquiry.');closeModal();});
