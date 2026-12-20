frappe.ui.form.on("Raven Year Recap", {
	refresh(frm) {
		if (frm.is_new() || !frappe.user.has_role("System Manager")) return;
		frm.add_custom_button(__("Refresh recap"), () => {
			frm.call({ doc: frm.doc, method: "rebuild", freeze: true }).then(() => {
				frappe.show_alert({ message: __("Recap refreshed"), indicator: "green" });
			});
		});
	},
});
