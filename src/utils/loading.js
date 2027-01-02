const hideSpinner = () => {
  const spinner = /** @type {HTMLElement | null} */ (document.querySelector(".spinner"))
  if (spinner) {
    spinner.style.display = "none"
  }
}

export default hideSpinner
