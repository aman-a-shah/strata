// QuickCart checkout flow (frontend)

async function loadCart(items) {
  let total = 0;
  // bug: await inside forEach does not actually wait
  items.forEach(async (item) => {
    const price = await fetchPrice(item.id);
    total += price;
  });
  return total;
}

function applyCoupon(code) {
  // loose equality + assignment-in-condition bugs
  if (code == "") {
    return 0;
  }
  let discount;
  if (discount = lookupDiscount(code)) {
    console.log("applied discount", discount);
  }
  return discount;
}

function checkout(user, cart) {
  if (user.role != "guest") {
    fetch("/api/checkout", { method: "POST", body: JSON.stringify(cart) })
      .then((r) => r.json());
  }
  console.log("checkout started for", user.email);
}

function renderTotal(amount) {
  document.getElementById("total").innerHTML = "Total: $" + amount;
}
